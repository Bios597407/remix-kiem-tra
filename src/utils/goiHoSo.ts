/* Gói các tệp Word giáo viên chọn vào một lần tải: mỗi tệp vẫn do bộ dựng theo file mẫu làm ra. */
import JSZip from 'jszip';
import { Packer } from 'docx';
import type { CauItem, ChuDeItem, ExamConfig, LuatConfig, ShuffledExamCode } from '../types/exam';
import { deBlob, deFileName, slug } from './deMau';
import { hoSoBlob, hoSoFileName } from './hoSoMau';
import { buildComparisonMatrixDocx } from './multiCodeExporter';
import { generateMasterComparisonMatrix } from './examShuffler';
import { saveBlob } from './wordMau';

export type TepHoSo = 'maTran' | 'dacTa' | 'de' | 'dapAn' | 'doiChieu';

export async function taiHoSo(chon: TepHoSo[], input: {
  config: ExamConfig; chuDeList: ChuDeItem[]; cauList: CauItem[]; luat: LuatConfig; codes: ShuffledExamCode[];
}): Promise<number> {
  const { config, codes } = input;
  const files: Array<[string, Blob]> = [];
  for (const loai of ['maTran', 'dacTa'] as const) {
    if (chon.includes(loai)) files.push([hoSoFileName(loai, input), await hoSoBlob(loai, input)]);
  }
  for (const [loai, phan] of [['de', 'examOnly'], ['dapAn', 'answersOnly']] as const) {
    if (!chon.includes(loai)) continue;
    for (const code of codes) files.push([deFileName(config, code.code, phan), await deBlob(config, code.questions, code.code, phan)]);
  }
  if (chon.includes('doiChieu') && codes.length > 1) {
    files.push(['Bang_doi_chieu_dap_an.docx', await Packer.toBlob(buildComparisonMatrixDocx(config, generateMasterComparisonMatrix(codes)))]);
  }
  if (files.length === 1) saveBlob(files[0][1], files[0][0]);
  else if (files.length) {
    const zip = new JSZip();
    files.forEach(([name, blob]) => zip.file(name, blob));
    saveBlob(await zip.generateAsync({ type: 'blob' }), `Ho_so_de_${slug(config.customSubject || config.subject)}_Lop_${config.grade}.zip`);
  }
  return files.length;
}
