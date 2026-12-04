export interface LyricPart {
  text: string;
  state: 'sung' | 'active' | 'pending';
}

export function validateLyricParts(value: unknown, current: string): LyricPart[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > 128) return undefined;
  const result: LyricPart[] = [];
  let text = '';
  for (const part of value) {
    if (!part || typeof part !== 'object' || Array.isArray(part)
      || Object.keys(part).some(key => key !== 'text' && key !== 'state')
      || typeof part.text !== 'string' || !part.text || /[\u0000-\u001f\u007f]/u.test(part.text)
      || (part.state !== 'sung' && part.state !== 'active' && part.state !== 'pending')) return undefined;
    text += part.text;
    if (text.length > 512) return undefined;
    result.push({ text: part.text, state: part.state });
  }
  return text === current ? result : undefined;
}
