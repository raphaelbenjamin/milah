/// A reader selection and its bounded audio window. Positions are UTF-16.
pub struct TimingRange<'a> {
    pub start: usize,
    pub end: usize,
    pub text: &'a str,
    pub clip: (f64, f64),
}

pub type TimingRow = [f64; 4];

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
        let in_range = |row: &&TimingRow| row[0] >= start as f64 && row[1] <= end as f64;
        let first = rows.iter().find(in_range)?;
        let last = rows.iter().rfind(in_range)?;
        let clip = ((first[2] + offset - 1.0).max(0.0), last[3] + offset + 1.0);
        (clip.1 > clip.0).then_some(Self { start, end, text, clip })
    }

    /// Replace only covered words. Keep unmatched words and all other pages.
    /// Reject replacements that would put the word outside its untouched neighbors.
    pub fn merge(&self, rows: &mut [TimingRow], aligned: &[TimingRow]) -> usize {
        let start = self.start as f64;
        let end = self.end as f64;
        let mut candidate = aligned.iter().peekable();
        let mut previous = 0.0_f64;
        let mut changed = 0;
        for i in 0..rows.len() {
            let original = rows[i];
            if original[0] >= end { break; }
            if original[0] >= start && original[1] <= end {
                let key = original[0] - start;
                while candidate.peek().is_some_and(|row| row[0] < key) { candidate.next(); }
                if let Some(row) = candidate.peek().filter(|row| row[0] == key && row[1] == original[1] - start) {
                    let next = rows.get(i + 1);
                    let next_uses_alignment = next.is_some_and(|next| aligned.binary_search_by(|a| a[0].total_cmp(&(next[0] - start)))
                        .ok().is_some_and(|j| next[1] <= end && aligned[j][1] == next[1] - start && aligned[j][2] >= row[2]));
                    let upper = if next_uses_alignment { f64::INFINITY } else { next.map_or(f64::INFINITY, |next| next[2]) };
                    if row[2] >= previous && row[2] < upper && row[3] >= row[2] {
                        rows[i][2] = row[2];
                        rows[i][3] = row[3].min(upper);
                        changed += 1;
                    }
                    candidate.next();
                }
            }
            previous = rows[i][2];
        }
        // Avoid introducing a backwards jump if a later replacement was rejected.
        for i in (0..rows.len().saturating_sub(1)).rev() {
            if rows[i][0] >= start && rows[i][0] < end && rows[i][2] > rows[i + 1][2] {
                return 0;
            }
        }
        changed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selected_range_respects_utf16_and_keeps_neighbors() {
        let mut rows = [[0.,2.,1.,2.], [3.,4.,3.,4.], [4.,5.,4.,5.], [6.,7.,6.,7.]];
        let range = TimingRange::new("🌙 你好 吗", &rows, 3, 5, 0.2).unwrap();
        assert_eq!(range.text, "你好");
        assert_eq!(range.clip, (2.2, 6.2));
        let changed = range.merge(&mut rows, &[[0.,1.,3.2,3.7], [1.,2.,3.7,4.3]]);
        assert_eq!(changed, 2);
        assert_eq!(rows, [[0.,2.,1.,2.], [3.,4.,3.2,3.7], [4.,5.,3.7,4.3], [6.,7.,6.,7.]]);
    }
}
