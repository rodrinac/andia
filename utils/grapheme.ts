type GraphemeSegmenter = new (
  locale?: string,
  options?: { granularity: 'grapheme' },
) => { segment(input: string): Iterable<{ segment: string }> };

const ZWJ = 0x200d;

function isRegionalIndicator(cp: number) {
  return cp >= 0x1f1e6 && cp <= 0x1f1ff;
}

/** Code points that attach to the previous one instead of starting a new character. */
function isExtender(cp: number) {
  return (
    cp === 0xfe0e || // text presentation selector
    cp === 0xfe0f || // emoji presentation selector
    (cp >= 0x1f3fb && cp <= 0x1f3ff) || // skin tones
    cp === 0x20e3 || // keycap
    (cp >= 0xe0020 && cp <= 0xe007f) || // tag sequences (🏴󠁧󠁢󠁳󠁣󠁴󠁿)
    (cp >= 0x0300 && cp <= 0x036f) // combining accents
  );
}

/** Fallback for engines without Intl.Segmenter (Hermes): walks emoji sequences by hand. */
function firstClusterFallback(input: string): string {
  const points = Array.from(input);
  const cp = (i: number) => points[i].codePointAt(0) ?? 0;
  let end = 1;

  if (isRegionalIndicator(cp(0)) && points.length > 1 && isRegionalIndicator(cp(1))) {
    end = 2; // a flag is a pair of regional indicators
  }

  while (end < points.length) {
    if (isExtender(cp(end))) {
      end += 1;
    } else if (cp(end) === ZWJ && end + 1 < points.length) {
      end += 2; // joiner + the emoji it glues on (👨‍👩‍👧, 🏳️‍🌈)
    } else {
      break;
    }
  }

  return points.slice(0, end).join('');
}

/** The first user-perceived character of `text`, keeping multi-code-point emoji whole. */
export function firstGrapheme(text: string): string {
  const input = text.trim();
  if (!input) return '';

  const Segmenter = (Intl as unknown as { Segmenter?: GraphemeSegmenter }).Segmenter;
  if (Segmenter) {
    for (const { segment } of new Segmenter(undefined, { granularity: 'grapheme' }).segment(
      input,
    )) {
      return segment;
    }
  }

  return firstClusterFallback(input);
}
