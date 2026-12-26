const countUnicodeCodePoints = (value: string): number => {
  let count = 0

  for (let index = 0; index < value.length; index += 1) {
    const codePoint = value.codePointAt(index)

    if (codePoint !== undefined && codePoint > 0xffff) {
      index += 1
    }

    count += 1
  }

  return count
}

export const hasAtLeastUnicodeCodePoints =
  (minimum: number) =>
  (value: string): boolean =>
    countUnicodeCodePoints(value) >= minimum

export const hasAtMostUnicodeCodePoints =
  (maximum: number) =>
  (value: string): boolean =>
    countUnicodeCodePoints(value) <= maximum
