/// A reader selection and its bounded audio window. Positions are UTF-16.
pub struct TimingRange<'a> {
    pub start: usize,
    pub end: usize,
    pub text: &'a str,
    pub clip: (f64, f64),
}

pub type TimingRow = [f64; 4];

/// Extra audio context on each side of the selected pages so Whisper can anchor
/// even when the existing timestamps drifted by several seconds.
const CLIP_PADDING_SECS: f64 = 8.0;
/// Maximum seam adjustment allowed when realigned timestamps correct drift
/// that crossed the previous or next untouched page's old boundary.
const MAX_SEAM_DRIFT_SECS: f64 = 20.0;

impl<'a> TimingRange<'a> {
    pub fn new(text: &'a str, rows: &[TimingRow], start: usize, end: usize, offset: f64) -> Option<Self> {
        if start >= end { return None; }
        let mut pos = 0;
        let mut left = None;
        let mut right = None;
        for (byte, c) in text.char_indices().chain(std::iter::once((text.len(), '\0'))) {
            if pos == start { left = Some(byte); }
            if pos == end { right = Some(byte); break; }
            pos += c.len_utf16();
        }
        let text = text.get(left?..right?)?;
        let in_range = |row: &&TimingRow| row[1] > start as f64 && row[0] < end as f64;
        let first = rows.iter().find(in_range)?;
        let last = rows.iter().rfind(in_range)?;
        let clip = ((first[2] + offset - CLIP_PADDING_SECS).max(0.0), last[3] + offset + CLIP_PADDING_SECS);
        (clip.1 > clip.0).then_some(Self { start, end, text, clip })
    }

    /// Replace timings covering [start, end) with freshly aligned rows.
    /// Supports updated word boundaries (e.g. Mandarin re-segmentation) and smooths
    /// modest drift across page seams while rejecting wildly out-of-order alignments.
    pub fn merge(&self, rows: &mut Vec<TimingRow>, aligned: &[TimingRow]) -> usize {
        let start = self.start as f64;
        let end = self.end as f64;
        let mut shifted: Vec<TimingRow> = Vec::with_capacity(aligned.len());
        let mut last_t0 = 0.0_f64;
        for &row in aligned {
            if !row[0].is_finite() || !row[1].is_finite() || !row[2].is_finite() || !row[3].is_finite() {
                continue;
            }
            if row[1] <= row[0] {
                continue;
            }
            let s = row[0] + start;
            let e = row[1] + start;
            if s < start || e > end {
                continue;
            }
            let t0 = row[2].max(last_t0);
            let t1 = row[3].max(t0);
            last_t0 = t0;
            shifted.push([s, e, t0, t1]);
        }
        if shifted.is_empty() {
            return 0;
        }
        let aligned_start = shifted[0][0];
        let aligned_end = shifted[shifted.len() - 1][1];
        let first_t0 = shifted[0][2];
        let last_t0 = shifted[shifted.len() - 1][2];

        let mut before: Vec<TimingRow> = Vec::new();
        let mut after: Vec<TimingRow> = Vec::new();
        for &row in rows.iter() {
            if row[1] <= aligned_start {
                before.push(row);
            } else if row[0] >= aligned_end {
                after.push(row);
            }
        }

        if let Some(prev) = before.last() {
            if prev[2] > first_t0 + MAX_SEAM_DRIFT_SECS {
                return 0;
            }
        }
        if let Some(next) = after.first() {
            if next[2] + MAX_SEAM_DRIFT_SECS < last_t0 {
                return 0;
            }
        }

        // Smooth immediate boundary rows if realigned timings corrected drift past an old seam.
        for row in before.iter_mut().rev() {
            if row[2] <= first_t0 && row[3] <= first_t0 {
                break;
            }
            if row[2] > first_t0 {
                row[2] = first_t0;
            }
            if row[3] > first_t0 {
                row[3] = first_t0.max(row[2]);
            }
        }
        for row in after.iter_mut() {
            if row[2] >= last_t0 {
                break;
            }
            row[2] = last_t0;
            if row[3] < last_t0 {
                row[3] = last_t0;
            }
        }

        let changed = shifted.len();
        rows.clear();
        rows.reserve(before.len() + changed + after.len());
        rows.extend(before);
        rows.extend(shifted);
        rows.extend(after);
        changed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selected_range_respects_utf16_and_keeps_neighbors() {
        let mut rows = vec![[0.,2.,1.,2.], [3.,4.,3.,4.], [4.,5.,4.,5.], [6.,7.,6.,7.]];
        let range = TimingRange::new("🌙 你好 吗", &rows, 3, 5, 0.2).unwrap();
        assert_eq!(range.text, "你好");
        assert_eq!(range.clip, (0.0, 13.2));
        let changed = range.merge(&mut rows, &[[0.,1.,3.2,3.7], [1.,2.,3.7,4.3]]);
        assert_eq!(changed, 2);
        assert_eq!(rows, vec![[0.,2.,1.,2.], [3.,4.,3.2,3.7], [4.,5.,3.7,4.3], [6.,7.,6.,7.]]);
    }

    #[test]
    fn merge_replaces_resegmented_mandarin_word_boundaries() {
        let mut rows = vec![[0.,2.,10.,11.], [2.,4.,11.,12.], [4.,6.,12.,13.]];
        let range = TimingRange::new("一家很好朋友", &rows, 2, 4, 0.0).unwrap();
        // Old single 2-char token [2, 4] split into two 1-char tokens [0, 1] and [1, 2].
        let changed = range.merge(&mut rows, &[[0.,1.,11.1,11.5], [1.,2.,11.5,11.9]]);
        assert_eq!(changed, 2);
        assert_eq!(rows, vec![[0.,2.,10.,11.], [2.,3.,11.1,11.5], [3.,4.,11.5,11.9], [4.,6.,12.,13.]]);
    }

    #[test]
    fn merge_corrects_drifted_page_across_old_seam_without_breaking_monotonicity() {
        let mut rows = vec![[0.,2.,103.,104.], [2.,4.,104.,106.], [4.,6.,106.,108.]];
        let range = TimingRange::new("今天天气很好", &rows, 2, 4, 0.0).unwrap();
        // True audio for middle word starts 3s earlier than old drifted neighbor.
        let changed = range.merge(&mut rows, &[[0.,2.,100.,102.]]);
        assert_eq!(changed, 1);
        assert!(rows.windows(2).all(|w| w[0][2] <= w[1][2]));
        assert_eq!(rows[1], [2., 4., 100., 102.]);
    }

    #[test]
    fn merge_rejects_wildly_out_of_order_alignment() {
        let original = vec![[0.,2.,100.,101.], [2.,4.,101.,102.], [4.,6.,102.,103.]];
        let mut rows = original.clone();
        let range = TimingRange::new("今天天气很好", &rows, 2, 4, 0.0).unwrap();
        let changed = range.merge(&mut rows, &[[0.,2.,50.,51.]]);
        assert_eq!(changed, 0);
        assert_eq!(rows, original);
    }
}
