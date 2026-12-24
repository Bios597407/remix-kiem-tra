/** Tên mã đề không kèm chữ "Mã", "Đề" ở đầu: "Mã A" → "A", "Đề Chẵn" → "Chẵn", "101" → "101". */
export const bareCode = (code: string) => code.trim().replace(/^(?:mã\s+đề|mã|đề)\s+(?=\S)/iu, '');

/** Cách gọi một mã đề, không lặp chữ: "101" → "Mã 101", "Mã A" → "Mã A", "Đề Chẵn" → "Đề Chẵn". */
export const codeName = (code: string) => (/^(?:mã|đề)\s+\S/iu.test(code.trim()) ? code.trim() : `Mã ${code.trim()}`);

/** Số thứ tự phần như trong file Word: đánh liền theo các phần có câu, đề không có Trả lời ngắn thì Tự luận là Phần III. */
export function partNames(parts: string[]): Record<string, string> {
  return Object.fromEntries(['part1', 'part2', 'part3', 'part4'].filter((p) => parts.includes(p)).map((p, i) => [p, `Phần ${['I', 'II', 'III', 'IV'][i]}`]));
}
