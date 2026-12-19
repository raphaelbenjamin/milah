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
// Automatic corrections may refine word timing, but larger shifts need a manual resync.
const MAX_AUTO_SHIFT: f64 = 1.0;

pub struct MergeOutcome {
    pub changed: usize,
    pub aligned_start: f64,
    pub aligned_end: f64,
}

impl<'a> TimingRange<'a> {
    pub fn new(text: &'a str, rows: &[TimingRow], start: usize, end: usize, offset: f64) -> Option<Self> {
        Self::new_with_hint(text, rows, start, end, offset, None)
    }

    pub fn new_with_hint(
        text: &'a str,
        rows: &[TimingRow],
        start: usize,
        end: usize,
        offset: f64,
        clip_hint: Option<(f64, f64)>,
    ) -> Option<Self> {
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
        let clip = if let Some((c0, c1)) = clip_hint {
            if !c0.is_finite() || !c1.is_finite() { return None; }
            let start_s = (c0 + offset).max(0.0);
            let end_s = c1 + offset;
            (start_s, end_s)
        } else {
            let in_range = |row: &&TimingRow| row[1] > start as f64 && row[0] < end as f64;
            let first = rows.iter().find(in_range)?;
            let last = rows.iter().rfind(in_range)?;
            ((first[2] + offset - CLIP_PADDING_SECS).max(0.0), last[3] + offset + CLIP_PADDING_SECS)
        };
        (clip.1 > clip.0).then_some(Self { start, end, text, clip })
    }

    /// Overlay one recognition result without retiming either neighbor.
    /// Keep unmatched leading/trailing words and reject ambiguous seams atomically.
    pub fn overlay_chunk(&self, rows: &mut Vec<TimingRow>, batch: &[TimingRow]) -> Option<MergeOutcome> {
        let offset = self.start as f64;
        let start = batch.first()?[0] + offset;
        let end = batch.last()?[1] + offset;
        let left = rows.partition_point(|r| r[1] <= start);
        let right = rows.partition_point(|r| r[0] < end);
        let old = rows.get(left..right)?;
        if old.first()?[0] != start || old.last()?[1] != end || start < offset || end > self.end as f64 {
            return None;
        }
        let mut previous = rows[..left].last().copied();
        let mut replacement = Vec::with_capacity(batch.len());
        for &[s, e, t0, t1] in batch {
            let row = [s + offset, e + offset, t0, t1];
            if !row.iter().all(|n| n.is_finite()) || e <= s || t0 < 0.0 || t1 <= t0 ||
                previous.is_some_and(|p| p[1] > row[0] || p[2] >= t0) {
                return None;
            }
            let first = old.get(old.partition_point(|r| r[1] <= row[0]))?;
            let last = old[..old.partition_point(|r| r[0] < row[1])].last()?;
            if (first[2] - t0).abs() > MAX_AUTO_SHIFT || (last[3] - t1).abs() > MAX_AUTO_SHIFT {
                return None;
            }
            previous = Some(row);
            replacement.push(row);
        }
        let last = previous?;
        if rows.get(right).is_some_and(|next| next[2] <= last[2]) {
            return None;
        }
        // Never drop timed words in a hole between recognition anchors.
        if old.iter().any(|r| !replacement.iter().any(|n| n[0] < r[1] && n[1] > r[0])) {
            return None;
        }
        rows.splice(left..right, replacement);
        Some(MergeOutcome { changed: batch.len(), aligned_start: batch[0][2], aligned_end: last[3] })
    }

    /// Replace timings covering [start, end) with freshly aligned rows.
    /// Supports updated word boundaries (e.g. Mandarin re-segmentation) and smooths
    /// modest drift across page seams while rejecting wildly out-of-order alignments.
    pub fn merge(&self, rows: &mut Vec<TimingRow>, aligned: &[TimingRow]) -> usize {
        self.merge_with_drift(rows, aligned, MAX_SEAM_DRIFT_SECS)
            .map(|o| o.changed)
            .unwrap_or(0)
    }

    pub fn merge_with_drift(
        &self,
        rows: &mut Vec<TimingRow>,
        aligned: &[TimingRow],
        max_drift: f64,
    ) -> Option<MergeOutcome> {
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
            return None;
        }
        let aligned_start_pos = shifted[0][0];
        let aligned_end_pos = shifted[shifted.len() - 1][1];
        let first_t0 = shifted[0][2];
        let last_t0 = shifted[shifted.len() - 1][2];
        let last_t1 = shifted[shifted.len() - 1][3];

        let mut before: Vec<TimingRow> = Vec::new();
        let mut after: Vec<TimingRow> = Vec::new();
        for &row in rows.iter() {
            if row[1] <= aligned_start_pos {
                before.push(row);
            } else if row[0] >= aligned_end_pos {
                after.push(row);
            }
        }

        if let Some(prev) = before.last() {
            if prev[2] > first_t0 + max_drift {
                return None;
            }
        }
        if let Some(next) = after.first() {
            if next[2] + max_drift < last_t0 {
                return None;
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
        Some(MergeOutcome {
            changed,
            aligned_start: first_t0,
            aligned_end: last_t1,
        })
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

    #[test]
    fn chunk_hint_does_not_authorize_large_audiobook_drift() {
        let mut rows = vec![[0.,2.,100.,102.], [2.,4.,102.,104.], [4.,6.,104.,106.]];
        let range = TimingRange::new_with_hint("今天天气很好", &rows, 2, 4, 0.0, Some((132.0, 145.0))).unwrap();
        assert_eq!(range.clip, (132.0, 145.0));
        let original = rows.clone();
        assert!(range.overlay_chunk(&mut rows, &[[0.,2.,136.5,138.2]]).is_none());
        assert_eq!(rows, original);
    }

    #[test]
    fn automatic_overlay_preserves_edges_and_rejects_stalls() {
        for text in ["אב גד הו זח", "ab cd ef gh", "今天 天气 很好 真好"] {
            let original = vec![[0.,2.,0.,1.], [3.,5.,1.,2.], [6.,8.,2.,3.], [9.,11.,3.,4.]];
            let range = TimingRange::new(text, &original, 3, 11, 0.).unwrap();
            let mut rows = original.clone();
            for bad in [vec![[0.,2.,6.,7.]], vec![[0.,2.,1.,2.],[3.,5.,1.,2.]],
                        vec![[0.,2.,1.,2.],[6.,8.,3.,4.]], vec![[0.,2.,2.,2.2]]] {
                assert!(range.overlay_chunk(&mut rows, &bad).is_none());
                assert_eq!(rows, original);
            }
            let out = range.overlay_chunk(&mut rows, &[[3.,5.,2.1,2.9]]).unwrap();
            assert_eq!((out.aligned_start, out.aligned_end), (2.1,2.9));
            assert_eq!(rows[2], [6.,8.,2.1,2.9]);
            assert_eq!(rows[..2], original[..2]);
            assert_eq!(rows[3], original[3]);
        }
    }
}
