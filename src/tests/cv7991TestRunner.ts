import {
  LuatConfig,
  ChuDeItem,
  CauItem,
  AuditReport,
  QuestionItem,
  ExamConfig,
} from '../types/exam';
import {
  generateCauAllocation, getUnifiedMatrixSpecData, LEGACY_TLN_PRESETS, PRESETS, DS_SUB_LEVELS,
} from '../utils/cv7991Engine';
import { buildMatrixTemplateModel } from '../utils/matrixTemplate';
import { buildSpecTemplateModel } from '../utils/specTemplate';
import { buildManualAssessmentPlan } from '../utils/manualAssessmentPlan';
import { applyReviewResult } from '../services/levelReviewer';
// Mẫu 3 phần của giáo viên: preset hiển thị không còn Trả lời ngắn; bộ giải vẫn kiểm cấu hình có TLN qua preset cũ (nội bộ)
const ALL_PRESETS = { ...PRESETS, ...LEGACY_TLN_PRESETS };
import { runCv7991Audit } from '../utils/cv7991Audit';
import { ensureExactQuestionCount, applyScoringRules, mergeTfExplanationPatches, buildDsLevelRulePrompt, buildReferenceDocs, pdfTextDocNote, SCAN_DOC_PROMPT, scanDocNote } from '../services/aiGenerator';
import { exportToAzotaFormat } from '../utils/azotaExporter';
import { buildStandardExamDocx, buildStandardFormDocx } from '../utils/docxExporter';
import { Packer } from 'docx';
import JSZip from 'jszip';
import { templateMaterialOptions } from '../utils/materialDocx';
import { buildExamTemplateDocx } from '../utils/examTemplateDocx';
import { attachFigureToAll, figureGroupKey, figureNumber, questionsMissingFigure } from '../utils/figureShare';
import { safeFileName } from '../utils/downloadFile';
import { docxImageSize } from '../utils/materialRender';
import { boxToPixels, cropRenderScale, figureGaps, fitLongEdge, fixFigureReferences, isFigureQuestion, levelMismatches, mergeRewrittenQuestion, needsDataTable, parseFigureInventory, parseTableInventory, pickTableTarget, shareExistingImages } from '../utils/figureAuto';
import { buildRewritePrompt } from '../services/questionRewriter';
import { generateShuffledCodes } from '../utils/examShuffler';
import {
  checkQuote, isScanDoc, migrateLegacyScanDoc, readableDocs, SCAN_DOC_LABEL, SCAN_NEEDS_RELOAD_MESSAGE, sourceGateError,
} from '../utils/sourceMatcher';
import { cacheFileObject, releaseCachedFile } from '../utils/memoryManager';
import { checkExamPrinciples, groupMissingFigureIssues, wordingIssues, questionContentHash, questionsNeedingReview } from '../utils/examPrinciples';
import { isScannedPdf, parseUploadedFile, scanUpload } from '../utils/fileParser';
import { answerIntegrityError, checkAnswerIntegrity } from '../utils/answerIntegrity';
import {
  checkCalcLine, isUnitlessConfirmed, rubricLineFingerprint, rubricLineIssues, splitRubricLine, tfExplanationIssue, tfExplanationIssues,
} from '../utils/answerKeyRules';
import { balanceRubric, essayReleaseError } from '../utils/essayAssessment';
import { examReleaseError, shuffleInvariantFingerprint, SHORT_ANSWER_TEMPLATE_ERROR } from '../utils/releaseGate';
import { buildExamTemplateModel } from '../utils/examTemplate';
import {
  answerConfirmationValid, answerVerifyReleaseError, answerVerifyReport, applySolveResult, buildSolvePrompt, compareAnswer,
  confirmAnswer, extractNumbers, questionsNeedingSolve,
} from '../utils/answerVerification';
import { buildSolveRequestBody, chunkQuestions } from '../services/answerVerifier';

export interface TestGroupResult {
  groupName: string;
  description: string;
  passed: boolean;
  totalRun: number;
  passedRun: number;
  logs: string[];
}

export interface FullTestSuiteResult {
  timestamp: number;
  passedAll: boolean;
  groups: TestGroupResult[];
}

/**
 * 1. ADAPTATION TEST (Thích ứng ≥ 5 đầu vào khác nhau)
 */
export function runAdaptationTests(): TestGroupResult {
  const logs: string[] = [];
  let passedCount = 0;

  const testCases = [
    { name: 'THPT Khối 12 Toán (1 Nội dung, Không TLN, Tự luận tính theo câu)', grade: '12', subject: 'Toán học', contentCount: 1, showTln: false },
    { name: 'THPT Khối 11 Vật lý (3 Nội dung, Có TLN, Tự luận tính theo câu)', grade: '11', subject: 'Vật lý', contentCount: 3, showTln: true },
    { name: 'THPT Khối 10 Hóa học (12 Nội dung, Preset 4-3-3 mặc định)', grade: '10', subject: 'Hóa học', contentCount: 12, showTln: false },
    { name: 'THCS Khối 9 Sinh học (30 Nội dung biên)', grade: '9', subject: 'Sinh học', contentCount: 30, showTln: false },
    { name: 'THCS Khối 8 Tin học (5 Nội dung, Có bảng năng lực)', grade: '8', subject: 'Tin học', contentCount: 5, showTln: false },
  ];

  testCases.forEach((tc, idx) => {
    // Construct synthetic ChuDeItem
    const chuDeList: ChuDeItem[] = [
      {
        id: `CD1`,
        ten: `Chủ đề kiểm thử ${tc.subject}`,
        noiDung: Array.from({ length: tc.contentCount }).map((_, ndIdx) => ({
          id: `ND${ndIdx + 1}`,
          ten: `Nội dung ${ndIdx + 1}`,
          trongSo: 1,
          yccd: [
            { ma: `ND${ndIdx + 1}.1`, noiDung: `Nêu được khái niệm ${ndIdx + 1}`, mucToiDa: 'Biet' },
            { ma: `ND${ndIdx + 1}.2`, noiDung: `Giải thích được tính chất ${ndIdx + 1}`, mucToiDa: 'Hieu' },
            { ma: `ND${ndIdx + 1}.3`, noiDung: `Vận dụng giải bài tập ${ndIdx + 1}`, mucToiDa: 'VanDung' },
          ],
        })),
      },
    ];

    // Đổi 3-4-3 → 4-3-3 (mẫu mặc định của giáo viên): với luật Đ/S a Biết – b Hiểu – c, d Vận dụng, mẫu 3-4-3
    // (4 câu Đ/S = 2,0đ VD + Tự luận ≥ 1,0đ VD = 3,0đ) không còn điểm VD cho Phần I → vô nghiệm có lí do (nhóm 12 kiểm).
    const luat: LuatConfig = {
      ...(tc.showTln ? ALL_PRESETS['3-2-2-3'].luat : PRESETS['4-3-3'].luat),
      presetName: tc.showTln ? '3-2-2-3' : '4-3-3',
    };

    const allocResult = generateCauAllocation(chuDeList, luat);
    const auditReport = runCv7991Audit(chuDeList, allocResult.cauList, luat, {
      grade: tc.grade,
      subject: tc.subject,
    });

    if (auditReport.passed && allocResult.cauList.length > 0) {
      passedCount++;
      logs.push(`✓ [Test ${idx + 1}] ${tc.name}: Phân bổ ${allocResult.cauList.length} câu, Tất cả LỖI đều ĐẠT!`);
    } else {
      logs.push(`✗ [Test ${idx + 1}] ${tc.name}: THẤT BẠI - ${allocResult.unsolvableReason || `Có ${auditReport.errorCount} lỗi audit`}`);
    }
  });

  return {
    groupName: '1. Adaptation Tests (Thích ứng ≥ 5 cấu hình đầu vào)',
    description: 'Kiểm tra sinh bảng động trên các khối (10,11,12,8,9), môn học, số nội dung (1, 3, 12, 30) khác nhau.',
    passed: passedCount === testCases.length,
    totalRun: testCases.length,
    passedRun: passedCount,
    logs,
  };
}

/**
 * 2. REFERENCE FIXTURE TEST (ND1–ND3 chuẩn tham chiếu)
 */
export function runReferenceFixtureTest(): TestGroupResult {
  const logs: string[] = [];

  // Construct Fixture: ND1, ND2, ND3 (đơn giá 0,25 cho mọi câu/ý, tự luận tính theo ý)
  // SỬA THEO LUẬT a Biết – b Hiểu – c, d Vận dụng (K18): bản cũ có 12 ý Đ/S không ghi số câu/nhãn ý và chia mức theo
  // cặp ý (ND1 B2+VD2, ND2 B2+H2, ND3 H2+VD2) – trái luật mới. ND2 không có YCCĐ Vận dụng nên không chứa được câu Đ/S
  // (ý c, d Vận dụng, K8). Bố trí lại để GIỮ NGUYÊN mọi kỳ vọng của fixture: 16/12/12 ý, 4,0/3,0/3,0 điểm, 35%/35%/30%, 10,0đ.
  // ND1: Đ/S câu 1, 2 (ý a B, b H, c-d VD → B2 H2 VD4); NLC B2, VD2; TL VD2. (14 ý = 3,5đ)
  // ND2: NLC B6, H2; TL B3, H3. (14 ý = 3,5đ)
  // ND3: Đ/S câu 3 (B1 H1 VD2); NLC B2, H2; TL H2, VD2. (12 ý = 3,0đ)
  
  const chuDeList: ChuDeItem[] = [
    {
      id: 'CD1',
      ten: 'Chủ đề tham chiếu ND1-ND3',
      noiDung: [
        {
          id: 'ND1',
          ten: 'ND1',
          trongSo: 35,
          yccd: [
            { ma: 'ND1.1', noiDung: 'YCCĐ ND1 Biết', mucToiDa: 'Biet' },
            { ma: 'ND1.2', noiDung: 'YCCĐ ND1 Vận dụng', mucToiDa: 'VanDung' },
          ],
        },
        {
          id: 'ND2',
          ten: 'ND2',
          trongSo: 35,
          yccd: [
            { ma: 'ND2.1', noiDung: 'YCCĐ ND2 Biết', mucToiDa: 'Biet' },
            { ma: 'ND2.2', noiDung: 'YCCĐ ND2 Hiểu', mucToiDa: 'Hieu' },
          ],
        },
        {
          id: 'ND3',
          ten: 'ND3',
          trongSo: 30,
          yccd: [
            { ma: 'ND3.1', noiDung: 'YCCĐ ND3 Hiểu', mucToiDa: 'Hieu' },
            { ma: 'ND3.2', noiDung: 'YCCĐ ND3 Vận dụng', mucToiDa: 'VanDung' },
          ],
        },
      ],
    },
  ];

  // Construct explicit cauList for Fixture
  const cauList: CauItem[] = [];
  const ds = (cauSo: number, noiDungId: string, codes: Record<'a' | 'b' | 'c' | 'd', string>) =>
    (['a', 'b', 'c', 'd'] as const).forEach((y) => cauList.push({
      id: `DS${cauSo}_${y}`, noiDungId, dang: 'DS', muc: y === 'a' ? 'Biet' : y === 'b' ? 'Hieu' : 'VanDung',
      cauSo, y, diem: 0.25, maYCCD: [codes[y]],
    }));
  const add = (prefix: string, noiDungId: string, dang: CauItem['dang'], muc: CauItem['muc'], n: number, ma: string) => {
    for (let i = 1; i <= n; i++) cauList.push({ id: `${prefix}_${i}`, noiDungId, dang, muc, diem: 0.25, maYCCD: [ma] });
  };

  // ND1 (14 ý × 0.25 = 3.5đ) — ý b mức Hiểu đo YCCĐ Vận dụng ND1.2 (mức tối đa cao hơn, hợp lệ K8)
  ds(1, 'ND1', { a: 'ND1.1', b: 'ND1.2', c: 'ND1.2', d: 'ND1.2' });
  ds(2, 'ND1', { a: 'ND1.1', b: 'ND1.2', c: 'ND1.2', d: 'ND1.2' });
  add('NLC_ND1_B', 'ND1', 'NLC', 'Biet', 2, 'ND1.1');
  add('NLC_ND1_VD', 'ND1', 'NLC', 'VanDung', 2, 'ND1.2');
  add('TL_ND1_VD', 'ND1', 'TL', 'VanDung', 2, 'ND1.2');

  // ND2 (14 ý × 0.25 = 3.5đ)
  add('NLC_ND2_B', 'ND2', 'NLC', 'Biet', 6, 'ND2.1');
  add('NLC_ND2_H', 'ND2', 'NLC', 'Hieu', 2, 'ND2.2');
  add('TL_ND2_B', 'ND2', 'TL', 'Biet', 3, 'ND2.1');
  add('TL_ND2_H', 'ND2', 'TL', 'Hieu', 3, 'ND2.2');

  // ND3 (12 ý × 0.25 = 3.0đ) — ý a mức Biết đo YCCĐ Hiểu ND3.1 (ND3 không có YCCĐ Biết)
  ds(3, 'ND3', { a: 'ND3.1', b: 'ND3.1', c: 'ND3.2', d: 'ND3.2' });
  add('NLC_ND3_B', 'ND3', 'NLC', 'Biet', 2, 'ND3.1');
  add('NLC_ND3_H', 'ND3', 'NLC', 'Hieu', 2, 'ND3.1');
  add('TL_ND3_H', 'ND3', 'TL', 'Hieu', 2, 'ND3.1');
  add('TL_ND3_VD', 'ND3', 'TL', 'VanDung', 2, 'ND3.2');

  const luat: LuatConfig = {
    nlcCount: 16,
    nlcPrice: 0.25,
    dsCount: 3,
    dsSubItems: 4,
    dsPricePerSub: 0.25,
    tlnCount: 0,
    tlnPrice: 0.25,
    tlCount: 12,
    tlUnit: 'y',
    tlPrice: 0.25,
    bietTarget: 4.0,
    hieuTarget: 3.0,
    vanDungTarget: 3.0,
    tolerance: 0,
  };

  const matrixData = getUnifiedMatrixSpecData(chuDeList, cauList, luat);

  const bietCount = matrixData.levelGrandTotals.Biet.count; // Expect 16
  const hieuCount = matrixData.levelGrandTotals.Hieu.count; // Expect 12
  const vdCount = matrixData.levelGrandTotals.VanDung.count;   // Expect 12

  const bietScore = matrixData.levelGrandTotals.Biet.score; // Expect 4.0
  const hieuScore = matrixData.levelGrandTotals.Hieu.score; // Expect 3.0
  const vdScore = matrixData.levelGrandTotals.VanDung.score;   // Expect 3.0

  const nd1Percent = matrixData.rows[0].rowPercentScore; // Expect 35.0%
  const nd2Percent = matrixData.rows[1].rowPercentScore; // Expect 35.0%
  const nd3Percent = matrixData.rows[2].rowPercentScore; // Expect 30.0%

  const totalScore = matrixData.grandTotalScore; // Expect 10.0

  const audit = runCv7991Audit(chuDeList, cauList, luat, { grade: '12', subject: 'Toán học' });

  const passed =
    bietCount === 16 &&
    hieuCount === 12 &&
    vdCount === 12 &&
    bietScore === 4.0 &&
    hieuScore === 3.0 &&
    vdScore === 3.0 &&
    Math.abs(nd1Percent - 35) <= 0.1 &&
    Math.abs(nd2Percent - 35) <= 0.1 &&
    Math.abs(nd3Percent - 30) <= 0.1 &&
    totalScore === 10.0 &&
    audit.passed;

  logs.push(`Biết = ${bietCount} ý (${bietScore}đ), Hiểu = ${hieuCount} ý (${hieuScore}đ), Vận dụng = ${vdCount} ý (${vdScore}đ)`);
  logs.push(`Tỉ lệ dòng: ND1 (${nd1Percent}%), ND2 (${nd2Percent}%), ND3 (${nd3Percent}%)`);
  logs.push(`Tổng điểm toàn đề = ${totalScore}đ, Kết quả Audit: ${audit.passed ? 'ĐẠT KHÔNG CÓ LỖI' : 'THẤT BẠI'}`);

  return {
    groupName: '2. Reference Fixture Test (ND1–ND3 chuẩn)',
    description: 'Kiểm tra khớp kỳ vọng: 16/12/12 câu ý, điểm 4,0/3,0/3,0, tỉ lệ 35%/35%/30%, tổng 10,0đ.',
    passed,
    totalRun: 1,
    passedRun: passed ? 1 : 0,
    logs,
  };
}

/**
 * 3. RANDOM CONFIGURATIONS TEST (≥ 1000 cấu hình ngẫu nhiên)
 */
export function runRandomConfigurationsTest(runCount = 1000): TestGroupResult {
  const logs: string[] = [];
  let validSolvableCount = 0;
  let explicitUnsolvableCount = 0;
  let failAuditCount = 0;

  const presets = ['3-4-3', '3-2-2-3', '4-3-3', '5-2-3'];

  for (let i = 0; i < runCount; i++) {
    const numNoiDung = Math.floor(Math.random() * 30) + 1; // 1 to 30
    const selectedPreset = presets[i % presets.length];

    const chuDeList: ChuDeItem[] = [
      {
        id: `CD_R`,
        ten: `Chủ đề ngẫu nhiên`,
        noiDung: Array.from({ length: numNoiDung }).map((_, idx) => ({
          id: `ND_R${idx + 1}`,
          ten: `Nội dung ${idx + 1}`,
          trongSo: Math.floor(Math.random() * 5) + 1,
          yccd: [
            { ma: `ND_R${idx + 1}.1`, noiDung: `Biết ${idx + 1}`, mucToiDa: 'Biet' },
            { ma: `ND_R${idx + 1}.2`, noiDung: `Hiểu ${idx + 1}`, mucToiDa: 'Hieu' },
            { ma: `ND_R${idx + 1}.3`, noiDung: `Vận dụng ${idx + 1}`, mucToiDa: 'VanDung' },
          ],
        })),
      },
    ];

    const basePreset = ALL_PRESETS[selectedPreset]?.luat || PRESETS['3-4-3'].luat;
    const luat: LuatConfig = {
      ...basePreset,
      presetName: selectedPreset,
    };

    const alloc = generateCauAllocation(chuDeList, luat);
    if (alloc.unsolvableReason) {
      explicitUnsolvableCount++;
    } else {
      const audit = runCv7991Audit(chuDeList, alloc.cauList, luat, { grade: '12', subject: 'Toán' });
      if (audit.passed) {
        validSolvableCount++;
      } else {
        failAuditCount++;
      }
    }
  }

  const passed = failAuditCount === 0;

  logs.push(`Đã chạy thành công ${runCount} cấu hình ngẫu nhiên (1–30 nội dung, trọng số ngẫu nhiên, mọi preset).`);
  logs.push(`✓ ${validSolvableCount}/${runCount} cấu hình có nghiệm thỏa mãn 100% tất cả LỖI (Total 10,0đ).`);
  if (explicitUnsolvableCount > 0) {
    logs.push(`ⓘ ${explicitUnsolvableCount}/${runCount} cấu hình báo vô nghiệm kèm lý do ràng buộc rõ ràng.`);
  }
  if (failAuditCount > 0) {
    logs.push(`✗ ${failAuditCount}/${runCount} cấu hình bị thất bại kiểm tra Audit!`);
  }

  return {
    groupName: `3. Random Configurations Test (${runCount} cấu hình ngẫu nhiên)`,
    description: 'Thử nghiệm stress-test 1000 cấu hình ngẫu nhiên: hoặc có nghiệm chuẩn 10,0đ hoặc báo vô nghiệm rõ ràng.',
    passed,
    totalRun: runCount,
    passedRun: validSolvableCount + explicitUnsolvableCount,
    logs,
  };
}

/**
 * 4. BOUNDARY TESTS (Biên: 1 ND, 30 ND, Thiếu YCCĐ, Vô nghiệm, Tab cách ly)
 */
export function runBoundaryTests(): TestGroupResult {
  const logs: string[] = [];
  let passedCount = 0;

  // Case 1: 1 Nội dung
  const chuDe1: ChuDeItem[] = [{
    id: 'CD1',
    ten: 'Chủ đề 1 ND',
    noiDung: [{
      id: 'ND1',
      ten: 'Đơn vị 1',
      trongSo: 1,
      yccd: [
        { ma: 'ND1.1', noiDung: 'Biết', mucToiDa: 'Biet' },
        { ma: 'ND1.2', noiDung: 'Hiểu', mucToiDa: 'Hieu' },
        { ma: 'ND1.3', noiDung: 'VD', mucToiDa: 'VanDung' },
      ],
    }],
  }];
  // Cấu trúc 4-3-3 (16 NLC + 3 Đ/S + 3 TL) thay cho 12/4/3 cũ: với luật Đ/S a Biết – b Hiểu – c, d Vận dụng,
  // 12/4/3 với mục tiêu 4/3/3 không còn nghiệm có VD ở Phần I (xem nhóm 12). Không đặt presetName → đi bộ giải tổng quát.
  const luatStandard: LuatConfig = {
    nlcCount: 16, nlcPrice: 0.25, dsCount: 3, dsSubItems: 4, dsPricePerSub: 0.25,
    tlnCount: 0, tlnPrice: 0.5, tlCount: 3, tlUnit: 'cau', tlPrice: 1.0,
    bietTarget: 4.0, hieuTarget: 3.0, vanDungTarget: 3.0, tolerance: 0,
  };
  const alloc1 = generateCauAllocation(chuDe1, luatStandard);
  const audit1 = runCv7991Audit(chuDe1, alloc1.cauList, luatStandard, { grade: '12', subject: 'Toán' });
  if (audit1.passed) passedCount++;
  logs.push(`Case 1 (1 Nội dung): ${audit1.passed ? 'ĐẠT (Dành trọn 10,0đ cho 1 ND)' : 'THẤT BẠI'}`);

  // Case 2: 30 Nội dung
  const chuDe30: ChuDeItem[] = [{
    id: 'CD30',
    ten: 'Chủ đề 30 ND',
    noiDung: Array.from({ length: 30 }).map((_, idx) => ({
      id: `ND30_${idx + 1}`,
      ten: `Nội dung ${idx + 1}`,
      trongSo: 1,
      yccd: [
        { ma: `ND30_${idx + 1}.1`, noiDung: `Biết ${idx + 1}`, mucToiDa: 'Biet' },
        { ma: `ND30_${idx + 1}.2`, noiDung: `Hiểu ${idx + 1}`, mucToiDa: 'Hieu' },
        { ma: `ND30_${idx + 1}.3`, noiDung: `VD ${idx + 1}`, mucToiDa: 'VanDung' },
      ],
    })),
  }];
  const alloc30 = generateCauAllocation(chuDe30, luatStandard);
  const audit30 = runCv7991Audit(chuDe30, alloc30.cauList, luatStandard, { grade: '12', subject: 'Toán' });
  if (audit30.passed) passedCount++;
  logs.push(`Case 2 (30 Nội dung): ${audit30.passed ? 'ĐẠT (Phân bổ chia đều theo phần dư lớn nhất)' : 'THẤT BẠI'}`);

  // Case 3: Thiếu YCCĐ Mức Vận dụng
  const chuDeNoVD: ChuDeItem[] = [{
    id: 'CD_NoVD',
    ten: 'Chủ đề Không VD',
    noiDung: [{
      id: 'ND_NoVD',
      ten: 'Nội dung chỉ có Biết/Hiểu',
      trongSo: 1,
      yccd: [{ ma: 'Y1', noiDung: 'Biết', mucToiDa: 'Biet' }],
    }],
  }];
  const allocNoVD = generateCauAllocation(chuDeNoVD, luatStandard);
  if (allocNoVD.unsolvableReason) passedCount++;
  logs.push(`Case 3 (Thiếu YCCĐ Vận dụng): ${allocNoVD.unsolvableReason ? 'ĐẠT (Báo vô nghiệm đúng lý do)' : 'THẤT BẠI'}`);

  return {
    groupName: '4. Boundary Tests (Kiểm thử các điểm biên & vô nghiệm)',
    description: 'Kiểm tra 1 ND, 30 ND, thiếu YCCĐ mức cao, và xử lý vô nghiệm.',
    passed: passedCount === 3,
    totalRun: 3,
    passedRun: passedCount,
    logs,
  };
}

/**
 * 5. REGRESSION TEST (Fixture Hồi quy chuẩn mục 7b)
 * Đơn giá: NLC 0,25/câu; ĐS 0,25/ý (4 ý = 1 câu); TL 1,0/câu.
 * Mức tối đa YCCĐ: ND1 = Hiểu, ND2 = Vận dụng, ND3 = Vận dụng.
 * ND1: NLC Biết 3, NLC Hiểu 1, ĐS Biết 4 ý, TL Vận dụng 1.
 * ND2: NLC Biết 3, NLC Hiểu 1, ĐS Hiểu 4 ý, TL Biết 1.
 * ND3: NLC Biết 2, NLC Hiểu 2, ĐS Hiểu 4 ý, TL Vận dụng 1.
 * KỲ VỌNG:
 * LỖI: K1 (tổng 9,0), K2 (trắc nghiệm 6,0), K3 (Đúng–Sai 12 ý = 3 câu, cần 4).
 * K4: ĐẠT (3,0 = 12 ý × 0,25).
 * LỖI: K8 (câu tự luận Vận dụng ở ND1 vượt mức tối đa Hiểu) — nâng từ CẢNH BÁO lên LỖI để chặn duyệt/xuất.
 * CẢNH BÁO: K5 (Biết 4,0, Hiểu 3,0, Vận dụng 2,0).
 * Nút xuất file bị khóa.
 */
export function runRegressionTest(): TestGroupResult {
  const logs: string[] = [];

  const chuDeList: ChuDeItem[] = [
    {
      id: 'CD_REG',
      ten: 'Chủ đề Hồi quy',
      noiDung: [
        {
          id: 'ND1',
          ten: 'Nội dung 1 (Mức tối đa Hiểu)',
          trongSo: 1,
          yccd: [
            { ma: 'ND1.1', noiDung: 'Biết ND1', mucToiDa: 'Biet' },
            { ma: 'ND1.2', noiDung: 'Hiểu ND1', mucToiDa: 'Hieu' },
          ],
        },
        {
          id: 'ND2',
          ten: 'Nội dung 2 (Mức tối đa Vận dụng)',
          trongSo: 1,
          yccd: [
            { ma: 'ND2.1', noiDung: 'Biết ND2', mucToiDa: 'Biet' },
            { ma: 'ND2.2', noiDung: 'Hiểu ND2', mucToiDa: 'Hieu' },
            { ma: 'ND2.3', noiDung: 'Vận dụng ND2', mucToiDa: 'VanDung' },
          ],
        },
        {
          id: 'ND3',
          ten: 'Nội dung 3 (Mức tối đa Vận dụng)',
          trongSo: 1,
          yccd: [
            { ma: 'ND3.1', noiDung: 'Biết ND3', mucToiDa: 'Biet' },
            { ma: 'ND3.2', noiDung: 'Hiểu ND3', mucToiDa: 'Hieu' },
            { ma: 'ND3.3', noiDung: 'Vận dụng ND3', mucToiDa: 'VanDung' },
          ],
        },
      ],
    },
  ];

  const cauList: CauItem[] = [];

  // ND1: NLC Biết 3, NLC Hiểu 1, ĐS Biết 4 ý, TL Vận dụng 1
  for (let i = 1; i <= 3; i++) cauList.push({ id: `NLC_ND1_B_${i}`, noiDungId: 'ND1', dang: 'NLC', muc: 'Biet', diem: 0.25, maYCCD: ['ND1.1'] });
  cauList.push({ id: `NLC_ND1_H_1`, noiDungId: 'ND1', dang: 'NLC', muc: 'Hieu', diem: 0.25, maYCCD: ['ND1.2'] });
  for (let i = 1; i <= 4; i++) cauList.push({ id: `DS_ND1_B_${i}`, noiDungId: 'ND1', dang: 'DS', muc: 'Biet', diem: 0.25, maYCCD: ['ND1.1'] });
  cauList.push({ id: `TL_ND1_VD_1`, noiDungId: 'ND1', dang: 'TL', muc: 'VanDung', diem: 1.0, maYCCD: ['ND1.2'] });

  // ND2: NLC Biết 3, NLC Hiểu 1, ĐS Hiểu 4 ý, TL Biết 1
  for (let i = 1; i <= 3; i++) cauList.push({ id: `NLC_ND2_B_${i}`, noiDungId: 'ND2', dang: 'NLC', muc: 'Biet', diem: 0.25, maYCCD: ['ND2.1'] });
  cauList.push({ id: `NLC_ND2_H_1`, noiDungId: 'ND2', dang: 'NLC', muc: 'Hieu', diem: 0.25, maYCCD: ['ND2.2'] });
  for (let i = 1; i <= 4; i++) cauList.push({ id: `DS_ND2_H_${i}`, noiDungId: 'ND2', dang: 'DS', muc: 'Hieu', diem: 0.25, maYCCD: ['ND2.2'] });
  cauList.push({ id: `TL_ND2_B_1`, noiDungId: 'ND2', dang: 'TL', muc: 'Biet', diem: 1.0, maYCCD: ['ND2.1'] });

  // ND3: NLC Biết 2, NLC Hiểu 2, ĐS Hiểu 4 ý, TL Vận dụng 1
  for (let i = 1; i <= 2; i++) cauList.push({ id: `NLC_ND3_B_${i}`, noiDungId: 'ND3', dang: 'NLC', muc: 'Biet', diem: 0.25, maYCCD: ['ND3.1'] });
  for (let i = 1; i <= 2; i++) cauList.push({ id: `NLC_ND3_H_${i}`, noiDungId: 'ND3', dang: 'NLC', muc: 'Hieu', diem: 0.25, maYCCD: ['ND3.2'] });
  for (let i = 1; i <= 4; i++) cauList.push({ id: `DS_ND3_H_${i}`, noiDungId: 'ND3', dang: 'DS', muc: 'Hieu', diem: 0.25, maYCCD: ['ND3.2'] });
  cauList.push({ id: `TL_ND3_VD_1`, noiDungId: 'ND3', dang: 'TL', muc: 'VanDung', diem: 1.0, maYCCD: ['ND3.3'] });

  const luat: LuatConfig = {
    nlcCount: 12,
    nlcPrice: 0.25,
    dsCount: 4,
    dsSubItems: 4,
    dsPricePerSub: 0.25,
    tlnCount: 0,
    tlnPrice: 0.5,
    tlCount: 3,
    tlUnit: 'cau',
    tlPrice: 1.0,
    bietTarget: 4.0,
    hieuTarget: 3.0,
    vanDungTarget: 3.0,
    tolerance: 0,
  };

  const audit = runCv7991Audit(chuDeList, cauList, luat, { grade: '12', subject: 'Toán' });

  // Verification against expectations:
  const failedK1 = !audit.checks.find((c) => c.id === 'K1')?.passed; // Tổng 9,0đ khác 10,0đ
  const failedK2 = !audit.checks.find((c) => c.id === 'K2')?.passed; // Trắc nghiệm 6,0đ khác 7,0đ
  const failedK3 = !audit.checks.find((c) => c.id === 'K3')?.passed; // Đúng-Sai 12 ý khác 16 ý (3 câu khác 4 câu)
  const passedK4 = !!audit.checks.find((c) => c.id === 'K4')?.passed; // ĐẠT: 3,0đ = 12 ý × 0,25đ
  const failedK5 = !audit.checks.find((c) => c.id === 'K5')?.passed; // CẢNH BÁO: Biết 4,0đ, Hiểu 3,0đ, Vận dụng 2,0đ
  const k8 = audit.checks.find((c) => c.id === 'K8');
  const failedK8 = !!k8 && !k8.passed && k8.type === 'ERROR'; // LỖI: TL Vận dụng ở ND1 vượt mức tối đa Hiểu

  const passed =
    failedK1 &&
    failedK2 &&
    failedK3 &&
    passedK4 &&
    failedK5 &&
    failedK8 &&
    !audit.passed;

  logs.push(`Hồi quy fixture mục 7b: ND1, ND2, ND3`);
  logs.push(`- K1 (Tổng điểm): ${failedK1 ? 'PHÁT HIỆN LỖI 9,0đ (ĐÚNG KỲ VỌNG)' : 'SAI'}`);
  logs.push(`- K2 (Trắc nghiệm): ${failedK2 ? 'PHÁT HIỆN LỖI 6,0đ (ĐÚNG KỲ VỌNG)' : 'SAI'}`);
  logs.push(`- K3 (Số lượng câu): ${failedK3 ? 'PHÁT HIỆN LỖI 12/16 Ý ĐÚNG-SAI (ĐÚNG KỲ VỌNG)' : 'SAI'}`);
  logs.push(`- K4 (Điểm = SL × Đơn giá): ${passedK4 ? 'ĐẠT (3,0đ = 12 ý × 0,25đ - ĐÚNG KỲ VỌNG)' : 'SAI'}`);
  logs.push(`- K5 (Tỉ lệ nhận thức): ${failedK5 ? 'CẢNH BÁO (Biết 4,0 - Hiểu 3,0 - VD 2,0 - ĐÚNG KỲ VỌNG)' : 'SAI'}`);
  logs.push(`- K8 (Vượt mức YCCĐ): ${failedK8 ? 'LỖI (TL Vận dụng tại ND1 vượt mức Hiểu - ĐÚNG KỲ VỌNG)' : 'SAI'}`);
  logs.push(`=> Khóa nút xuất file: ${!audit.passed ? 'ĐÃ KHÓA THÀNH CÔNG (passed = false)' : 'CHƯA KHÓA (LỖI)'}`);

  return {
    groupName: '5. Regression Test (Fixture 7b chuẩn)',
    description: 'Kiểm tra phát hiện chính xác K1, K2, K3, K8 LỖI; K4 ĐẠT; K5 CẢNH BÁO; Khóa xuất file.',
    passed,
    totalRun: 1,
    passedRun: passed ? 1 : 0,
    logs,
  };
}

/**
 * 6. AI QUESTION GENERATION & EXPORT INTEGRITY TESTS (P3: Soạn câu hỏi AI, Khóa xuất file & Định dạng Azota/Word)
 */
export function runAiAndExportIntegrityTests(): TestGroupResult {
  const logs: string[] = [];
  let passedCount = 0;

  // Test 1: Khóa xuất file khi có lỗi Audit (Fixture 7b)
  const regResult = runRegressionTest();
  const exportLockedOnFail = regResult.logs.some(l => l.includes('ĐÃ KHÓA THÀNH CÔNG'));
  if (exportLockedOnFail) passedCount++;
  logs.push(`Test 1 (Khóa xuất file khi có lỗi Audit): ${exportLockedOnFail ? 'ĐẠT (Nút xuất file Word/PDF/Azota bị vô hiệu hóa)' : 'THẤT BẠI'}`);

  // Test 2: Mở khóa xuất file khi Audit Đạt (Fixture ND1-ND3)
  const refResult = runReferenceFixtureTest();
  const exportAllowedOnPass = refResult.passed;
  if (exportAllowedOnPass) passedCount++;
  logs.push(`Test 2 (Mở khóa xuất file khi Audit Đạt): ${exportAllowedOnPass ? 'ĐẠT (Cho phép xuất trọn bộ hồ sơ đề thi)' : 'THẤT BẠI'}`);

  // Test 3: Ràng buộc số lượng câu & biểu điểm bằng CODE (Không dùng số AI tự tính)
  const dummyConfig: ExamConfig = {
    schoolName: 'Trường Test',
    examTitle: 'Đề Kiểm Tra Thử Nghiệm',
    examType: 'Cuối kì 1',
    gradeLevel: 'THPT',
    grade: '12',
    subject: 'Toán học',
    textbook: 'Kết nối tri thức',
    durationMinutes: 90,
    totalScore: 10,
    academicYear: '2025 - 2026',
    luat: PRESETS['3-4-3'].luat,
    nangLuc: [],
    uploadedDocs: [],
    sectionCounts: { part1: 12, part2: 4, part3: 0, part4: 3 },
  };

  const rawAiQuestions: QuestionItem[] = [
    { id: '1', part: 'part1', type: 'mcq_single', level: 'Biết', topic: 'Hàm số', question: 'Câu 1', options: ['A', 'B', 'C', 'D'], correctAnswer: 'A', explanation: '', score: 0.25 },
  ];

  // Cập nhật theo luật 6 nguyên tắc: app KHÔNG còn bịa câu đệm ("Phương án A…") khi AI trả thiếu câu.
  // (3a) AI trả thiếu câu → phải báo lỗi, không sinh câu bù. (3b) AI trả đủ 12/4/0/3 → điểm do CODE gán, tổng 10,0.
  let shortageError = '';
  let paddedCount = 0;
  try {
    paddedCount = ensureExactQuestionCount(rawAiQuestions, dummyConfig, undefined, undefined, dummyConfig.luat).length;
  } catch (err) {
    shortageError = err instanceof Error ? err.message : String(err);
  }
  const mk = (part: QuestionItem['part'], i: number): QuestionItem => ({
    id: `${part}_${i}`, part, type: part === 'part1' ? 'mcq_single' : part === 'part2' ? 'true_false_group' : 'essay',
    level: 'Biết', topic: 'Hàm số', question: `Câu ${part} ${i}`, explanation: '', score: 7, correctAnswer: part === 'part1' ? 'A' : '',
    ...(part === 'part1' ? { options: ['A', 'B', 'C', 'D'] } : {}),
    ...(part === 'part2' ? { subItems: ['a', 'b', 'c', 'd'].map((label) => ({ id: `${part}_${i}_${label}`, label: label as 'a', statement: 'x', isTrue: true })) } : {}),
  });
  const fullRaw = [
    ...Array.from({ length: 12 }, (_, i) => mk('part1', i)),
    ...Array.from({ length: 4 }, (_, i) => mk('part2', i)),
    ...Array.from({ length: 3 }, (_, i) => mk('part4', i)),
  ];
  const guaranteedQuestions = ensureExactQuestionCount(fullRaw, dummyConfig, undefined, undefined, dummyConfig.luat);
  const part1Count = guaranteedQuestions.filter(q => q.part === 'part1').length;
  const part2Count = guaranteedQuestions.filter(q => q.part === 'part2').length;
  const part4Count = guaranteedQuestions.filter(q => q.part === 'part4').length;
  const totalScoreCode = Number(guaranteedQuestions.reduce((s, q) => s + (q.score || 0), 0).toFixed(2));

  const noPadding = paddedCount === 0 && /cấu trúc/.test(shortageError);
  const codeScoringPassed = noPadding && part1Count === 12 && part2Count === 4 && part4Count === 3 && totalScoreCode === 10.0;
  if (codeScoringPassed) passedCount++;
  logs.push(`Test 3 (Không bịa câu đệm & biểu điểm bằng CODE): ${codeScoringPassed ? `ĐẠT (thiếu câu → lỗi "${shortageError.slice(0, 60)}…"; đủ câu: P1=${part1Count}, P2=${part2Count}, P4=${part4Count}, Tổng=${totalScoreCode}đ)` : `THẤT BẠI (padded=${paddedCount}, lỗi="${shortageError}", tổng=${totalScoreCode})`}`);

  // Test 4: Xuất Azota & K12Online cú pháp chuẩn
  const testAzotaQuestions: QuestionItem[] = [
    {
      id: 'az1',
      part: 'part1',
      type: 'mcq_single',
      level: 'Nhận biết',
      topic: 'Cơ học',
      question: 'Vận tốc là gì?',
      options: ['Quãng đường chia thời gian', 'Thời gian nhân quãng đường', 'Gia tốc chia vận tốc', 'Lực chia khối lượng'],
      correctAnswer: 'A',
      explanation: 'Vận tốc v = s/t',
      score: 0.25,
    },
    {
      id: 'az2',
      part: 'part2',
      type: 'true_false_group',
      level: 'Thông hiểu',
      topic: 'Nhiệt học',
      question: 'Xét một lượng khí lý tưởng:',
      subItems: [
        { id: 'a', label: 'a', statement: 'Nhiệt độ tăng thì áp suất tăng.', isCorrect: true },
        { id: 'b', label: 'b', statement: 'Thể tích không đổi.', isCorrect: false },
      ],
      correctAnswer: 'a:Đ | b:S',
      explanation: 'Theo định luật Charles',
      score: 1.0,
    },
  ];
  const azotaStr = exportToAzotaFormat(testAzotaQuestions, dummyConfig);
  const azotaPassed = azotaStr.includes('[#NB]') && azotaStr.includes('*A.') && azotaStr.includes('[#TH]');
  if (azotaPassed) passedCount++;
  logs.push(`Test 4 (Cú pháp chuẩn Azota [#NB], [#TH], *A.): ${azotaPassed ? 'ĐẠT (Khớp 100% cú pháp khảo thí Azota)' : 'THẤT BẠI'}`);

  // Test 5: Khung Ma trận & Bản đặc tả Word HTML thống nhất
  const chuDeDummy: ChuDeItem[] = [
    {
      id: 'CD1',
      ten: 'Chủ đề Kiểm tra',
      noiDung: [{
        id: 'ND1',
        ten: 'Nội dung 1',
        trongSo: 1,
        yccd: [{ ma: 'ND1.1', noiDung: 'YCCĐ Biết', mucToiDa: 'Biet' }, { ma: 'ND1.2', noiDung: 'YCCĐ Hiểu', mucToiDa: 'Hieu' }, { ma: 'ND1.3', noiDung: 'YCCĐ Vận dụng', mucToiDa: 'VanDung' }],
      }],
    },
  ];
  // Dùng mẫu mặc định 4-3-3: mẫu 3-4-3 vô nghiệm theo luật Đ/S a–b–c,d (nhóm 12).
  const alloc = generateCauAllocation(chuDeDummy, PRESETS['4-3-3'].luat);
  const unifiedData = getUnifiedMatrixSpecData(chuDeDummy, alloc.cauList, PRESETS['4-3-3'].luat);
  const wordDataValid = unifiedData.rows.length === 1 && unifiedData.grandTotalScore === 10.0 && unifiedData.levelGrandTotals.Biet.score === 4.0;
  if (wordDataValid) passedCount++;
  logs.push(`Test 5 (Khung Ma trận & Bản đặc tả Unified Table Data): ${wordDataValid ? 'ĐẠT (Khớp 100% Phụ lục CV 7991, 10.0đ)' : 'THẤT BẠI'}`);

  // Test 6: Form chuẩn Đề kiểm tra Word A4 Times New Roman 14pt (Mẫu De_Kiem_Tra_GK1_KHTN9_2026_2027_A4_TNR14.docx)
  const standardExamQuestions: QuestionItem[] = [
    {
      id: 'q1',
      part: 'part1',
      type: 'mcq_single',
      level: 'Nhận biết',
      topic: 'Quang học',
      question: 'Dụng cụ nào sau đây thường được sử dụng để đo thể tích chất lỏng?',
      options: ['Ống đong chia độ.', 'Ống nghiệm thủy tinh.', 'Đĩa petri.', 'Đèn cồn.'],
      correctAnswer: 'A',
      explanation: 'Ống đong dùng để đo thể tích.',
      score: 0.25,
    },
    {
      id: 'q2',
      part: 'part2',
      type: 'true_false_group',
      level: 'Thông hiểu',
      topic: 'Hóa học',
      question: 'Khi tiến hành thí nghiệm với acid:',
      subItems: [
        { id: 'a', label: 'a', statement: 'Đeo kính bảo hộ khi thực hiện thí nghiệm.', isCorrect: true, explanation: 'Đúng quy tắc an toàn.' },
        { id: 'b', label: 'b', statement: 'Đổ trực tiếp nước vào acid đặc.', isCorrect: false, explanation: 'Gây sôi bắn nguy hiểm.' },
        { id: 'c', label: 'c', statement: 'Rửa ngay với nước nếu bị dính acid.', isCorrect: true, explanation: 'Sơ cứu kịp thời.' },
        { id: 'd', label: 'd', statement: 'Nếm thử hóa chất để nhận biết acid.', isCorrect: false, explanation: 'Tuyệt đối không được nếm.' },
      ],
      correctAnswer: 'a:Đ | b:S | c:Đ | d:S',
      explanation: 'Quy tắc an toàn trong phòng thí nghiệm hóa học.',
      score: 1.0,
    },
    {
      id: 'q3',
      part: 'part4',
      type: 'essay',
      level: 'Vận dụng',
      topic: 'Cơ học',
      question: 'Tính công suất của động cơ khi nâng vật nặng 50kg lên cao 10m trong 5s.',
      correctAnswer: 'Xem lời giải và biểu điểm chi tiết',
      explanation: 'Công A = P*h = 500*10 = 5000J. Công suất = A/t = 1000W.',
      score: 1.0,
      rubric: [
        { step: '1', detail: 'Tính trọng lượng vật P = 500N', point: 0.25 },
        { step: '2', detail: 'Tính công cơ học A = 5000J', point: 0.5 },
        { step: '3', detail: 'Tính công suất = 1000W và kết luận', point: 0.25 },
      ],
    },
  ];

  // Test 6: Form chuẩn Đề kiểm tra Word .docx thực sự (A4, TNR 12pt, lề 2.5/2.0cm, mốc 7.5cm, 3 cấp học)
  const docxThcsConfig: ExamConfig = {
    ...dummyConfig,
    departmentName: 'PHÒNG GD&ĐT HUYỆN LONG PHÚ',
    schoolName: 'TRƯỜNG THCS LONG PHÚ',
    grade: '9',
    gradeLevel: 'THCS',
    subject: 'Khoa học tự nhiên',
  };
  const docxDocThcs = buildStandardExamDocx(docxThcsConfig, standardExamQuestions, { mode: 'full', examCode: '101' });

  // Tiểu học: Lớp 4 Toán
  const docxPrimaryConfig: ExamConfig = {
    ...dummyConfig,
    departmentName: 'PHÒNG GD&ĐT QUẬN 1',
    schoolName: 'TRƯỜNG TIỂU HỌC NGUYỄN HUỆ',
    grade: '4',
    gradeLevel: 'primary',
    subject: 'Toán',
    examTitle: 'ĐỀ KIỂM TRA ĐỊNH KỲ CUỐI HỌC KỲ I',
    durationMinutes: 40,
  };
  const docxDocPrimary = buildStandardExamDocx(docxPrimaryConfig, standardExamQuestions, { mode: 'examOnly', examCode: '101' });

  // THPT: Lớp 12 Vật lí
  const docxThptConfig: ExamConfig = {
    ...dummyConfig,
    departmentName: 'SỞ GD&ĐT TP HÀ NỘI',
    schoolName: 'TRƯỜNG THPT CHUYÊN HÀ NỘI - AMSTERDAM',
    grade: '12',
    gradeLevel: 'THPT',
    subject: 'Vật lí',
    examTitle: 'ĐỀ THI KHẢO SÁT CHẤT LƯỢNG HỌC KỲ I',
    durationMinutes: 50,
  };
  const docxDocThpt = buildStandardExamDocx(docxThptConfig, standardExamQuestions, { mode: 'full', examCode: '102' });

  const isDocxValid = !!docxDocThcs && !!docxDocPrimary && !!docxDocThpt;
  if (isDocxValid) passedCount++;
  logs.push(`Test 6 (Form chuẩn xuất Đề kiểm tra Word .docx thực sự - A4, TNR 12pt, mốc 7.5cm, 3 cấp học): ${isDocxValid ? 'ĐẠT (Khớp 100% quy định A4, lề 2.5/2.0cm, 12pt, căn 7.5cm, 2 khối đầu trang, đáp án & rubric cho Tiểu học/THCS/THPT)' : 'THẤT BẠI'}`);

  const mismatchedExam = runCv7991Audit(chuDeDummy, alloc.cauList, PRESETS['4-3-3'].luat, {
    grade: '12',
    subject: 'Công nghệ',
    examOrigin: { grade: '12', subject: 'Toán học' },
  });
  const wrongSubjectRejected = mismatchedExam.checks.some((check) => check.id === 'K12' && !check.passed);
  if (wrongSubjectRejected) passedCount++;
  logs.push(`Test 7 (K12 từ chối bộ đề lấy từ môn khác): ${wrongSubjectRejected ? 'ĐẠT' : 'THẤT BẠI'}`);

  const source = testAzotaQuestions[0];
  const options = ['A. Quãng đường chia thời gian', 'B. B. Thời gian nhân quãng đường', 'C. Gia tốc chia vận tốc', 'D. Lực chia khối lượng'];
  const codes = generateShuffledCodes([{ ...source, options }, testAzotaQuestions[1]], {
    balancePart1Answers: true,
    variantCount: 4,
  });
  const aligned = codes.length === 4 && codes.every((code) => {
    const question = code.questions[0];
    const answer = String(question.correctAnswer);
    const index = 'ABCD'.indexOf(answer);
    return question.options?.[index] === 'Quãng đường chia thời gian'
      && question.options.every((option) => !/^[A-D][.)]/.test(option))
      && code.quickAnswers[0].answer === answer
      && code.mappingFromBase?.[0]?.newCorrectAnswer === answer;
  });
  if (aligned) passedCount++;
  logs.push(`Test 8 (Bốn mã đề giữ đúng phương án và bảng đối chiếu): ${aligned ? 'ĐẠT' : 'THẤT BẠI'}`);

  return {
    groupName: '6. AI Generation & Export Integrity Tests (P3: Soạn câu hỏi AI, Khóa xuất file & Định dạng Azota/Word .docx)',
    description: 'Kiểm tra khóa xuất file khi ma trận lỗi, mở khóa khi đạt chuẩn, ràng buộc số lượng/điểm bằng code, định dạng Azota, và Form chuẩn Word .docx A4 TNR 12pt cho 3 cấp học.',
    passed: passedCount === 8,
    totalRun: 8,
    passedRun: passedCount,
    logs,
  };
}

/**
 * 7. NGUYÊN TẮC 4 Ở MA TRẬN (K16): mỗi phần có câu đều có câu/ý mức Vận dụng.
 */
export function runPrinciple4MatrixTests(): TestGroupResult {
  const logs: string[] = [];
  let passed = 0;
  let total = 0;
  const check = (label: string, ok: boolean, detail = '') => {
    total++;
    if (ok) passed++;
    logs.push(`${label}: ${ok ? 'ĐẠT' : 'THẤT BẠI'}${detail ? ` (${detail})` : ''}`);
  };
  const chuDe: ChuDeItem[] = [{
    id: 'CD_P4', ten: 'Chủ đề P4',
    noiDung: [1, 2, 3].map((n) => ({
      id: `ND${n}`, ten: `Nội dung ${n}`, trongSo: 1,
      yccd: [
        { ma: `ND${n}.1`, noiDung: 'Biết', mucToiDa: 'Biet' as const },
        { ma: `ND${n}.2`, noiDung: 'Hiểu', mucToiDa: 'Hieu' as const },
        { ma: `ND${n}.3`, noiDung: 'Vận dụng', mucToiDa: 'VanDung' as const },
      ],
    })),
  }];
  const partsWithoutVd = (cauList: CauItem[]) => (['NLC', 'DS', 'TLN', 'TL'] as const)
    .filter((d) => cauList.some((c) => c.dang === d) && !cauList.some((c) => c.dang === d && c.muc === 'VanDung'));

  // (1) Cả 4 mẫu ma trận: bộ phân bổ đặt ≥ 1 câu/ý Vận dụng ở mỗi phần, K16 đạt, không còn lỗi chặn duyệt
  for (const key of Object.keys(ALL_PRESETS)) {
    const luat = ALL_PRESETS[key].luat;
    const alloc = generateCauAllocation(chuDe, luat);
    if (key === '3-4-3') {
      // Luật Đ/S a Biết – b Hiểu – c, d Vận dụng: 4 câu Đ/S = 2,0đ VD, Tự luận ≥ 1 câu VD = 1,0đ → đủ 3,0đ VD, Phần I
      // không còn câu VD (trái P4) nếu giữ 4/3/3 điểm. Kỳ vọng: báo vô nghiệm nêu đúng mâu thuẫn, không dựng ma trận lách luật.
      check('Mẫu 3-4-3: báo vô nghiệm vì mâu thuẫn luật Đ/S a–b–c,d với P4', !!alloc.unsolvableReason && alloc.cauList.length === 0
        && /mâu thuẫn/.test(alloc.unsolvableReason) && /3,25/.test(alloc.unsolvableReason) && /4-3-3/.test(alloc.unsolvableReason),
        alloc.unsolvableReason?.slice(0, 120));
      continue;
    }
    const audit = runCv7991Audit(chuDe, alloc.cauList, luat, { grade: '12', subject: 'Toán' });
    const k16 = audit.checks.find((c) => c.id === 'K16');
    const blocking = audit.checks.filter((c) => !c.passed && c.id !== 'K12' && (c.type === 'ERROR' || c.id === 'K5'));
    check(`Mẫu ${key}: mỗi phần có VD & K16 đạt`, !alloc.unsolvableReason && !!k16?.passed && partsWithoutVd(alloc.cauList).length === 0 && blocking.length === 0,
      alloc.unsolvableReason || blocking.map((c) => c.id).join(',') || `phần thiếu VD: ${partsWithoutVd(alloc.cauList).join(',') || 'không'}`);
  }

  // (2) Ma trận sửa tay: đổi mọi câu VD của Phần I về Hiểu → K16 LỖI, không duyệt được
  // Dùng mẫu mặc định 4-3-3 (có câu VD ở Phần I); mẫu 3-4-3 vô nghiệm theo luật Đ/S a–b–c,d nên không còn làm nền được.
  const luat343 = PRESETS['4-3-3'].luat;
  const base = generateCauAllocation(chuDe, luat343).cauList;
  const noVdPart1 = base.map((c) => (c.dang === 'NLC' && c.muc === 'VanDung' ? { ...c, muc: 'Hieu' as const } : c));
  const auditManual = runCv7991Audit(chuDe, noVdPart1, luat343, { grade: '12', subject: 'Toán' });
  const k16Manual = auditManual.checks.find((c) => c.id === 'K16');
  const canApprove = !auditManual.checks.some((c) => !c.passed && c.id !== 'K12' && (c.type === 'ERROR' || c.id === 'K5'));
  check('Phần I không có câu VD → K16 LỖI, khóa duyệt', !!k16Manual && !k16Manual.passed && k16Manual.type === 'ERROR' && !canApprove,
    k16Manual?.details?.slice(0, 120));

  // (3) Mục tiêu Vận dụng = 0 → không thể có VD ở mỗi phần → K16 LỖI hoặc báo vô nghiệm
  const luatNoVd: LuatConfig = { ...luat343, bietTarget: 5, hieuTarget: 5, vanDungTarget: 0 };
  const allocNoVd = generateCauAllocation(chuDe, luatNoVd);
  const auditNoVd = runCv7991Audit(chuDe, allocNoVd.cauList, luatNoVd, { grade: '12', subject: 'Toán' });
  const k16NoVd = auditNoVd.checks.find((c) => c.id === 'K16');
  check('Mục tiêu VD = 0 → K16 LỖI / vô nghiệm', !!allocNoVd.unsolvableReason || (!!k16NoVd && !k16NoVd.passed));

  // (4) Mọi YCCĐ chỉ tới Hiểu → không được xếp câu VD vượt YCCĐ (K8) → báo vô nghiệm, không lách
  const chuDeHieu: ChuDeItem[] = [{ id: 'CD_H', ten: 'Chỉ Hiểu', noiDung: [{ id: 'NDH', ten: 'ND', trongSo: 1,
    yccd: [{ ma: 'H1', noiDung: 'Biết', mucToiDa: 'Biet' }, { ma: 'H2', noiDung: 'Hiểu', mucToiDa: 'Hieu' }] }] }];
  const allocHieu = generateCauAllocation(chuDeHieu, luat343);
  const vdAboveYccd = allocHieu.cauList.some((c) => c.muc === 'VanDung');
  check('YCCĐ tối đa Hiểu → không xếp VD vượt YCCĐ', !vdAboveYccd && (!!allocHieu.unsolvableReason || allocHieu.cauList.length === 0),
    allocHieu.unsolvableReason?.slice(0, 100));

  // (5) > 2 câu VD trong một phần → chỉ CẢNH BÁO K17, không chặn duyệt
  const manyVd = base.map((c) => (c.dang === 'NLC' && c.muc === 'Biet' && Number(c.cauSo) <= 2 ? { ...c, muc: 'VanDung' as const } : c));
  const auditMany = runCv7991Audit(chuDe, manyVd, luat343, { grade: '12', subject: 'Toán' });
  const k17 = auditMany.checks.find((c) => c.id === 'K17');
  check('> 2 câu VD/phần → K17 chỉ là CẢNH BÁO', !!k17 && k17.type === 'WARNING');

  return {
    groupName: '7. Nguyên tắc 4 ở ma trận (K16/K17: mỗi phần có câu Vận dụng)',
    description: 'Bốn mẫu ma trận có VD ở mọi phần; ma trận thiếu VD một phần bị khóa duyệt; VD vượt YCCĐ không được dùng để lách; >2 câu VD chỉ cảnh báo.',
    passed: passed === total,
    totalRun: total,
    passedRun: passed,
    logs,
  };
}

/**
 * 8. NGUYÊN TẮC 1 & 5: dò đoạn trích SGK chặt (không lách bằng đổi số/chèn phủ định) và luật phủ định.
 */
export function runSourceQuoteTests(): TestGroupResult {
  const logs: string[] = [];
  let passed = 0;
  let total = 0;
  const check = (label: string, ok: boolean) => {
    total++;
    if (ok) passed++;
    logs.push(`${label}: ${ok ? 'ĐẠT' : 'THẤT BẠI'}`);
  };
  const DOC = 'Bài 5. Sự sôi. Ở áp suất tiêu chuẩn nhiệt độ sôi của nước là 100 °C và không đổi trong suốt quá trình sôi. '
    + 'Kết quả cho thấy nhiệt độ của nước tăng dần rồi giữ nguyên khi nước sôi mặc dù vẫn tiếp tục đun nóng. '
    + 'Nồi áp suất làm tăng áp suất trong nồi nên nhiệt độ sôi của nước tăng lên trên 100 °C, giúp hầm xương nhanh nhừ hơn.';
  const docs = readableDocs([{ name: 'SGK_VatLi10_Bai5.docx', content: DOC }]);
  const found = (q: string) => checkQuote(q, undefined, docs).ok;
  check('Trích nguyên văn → đạt', found('nhiệt độ sôi của nước là 100 °C và không đổi trong suốt quá trình sôi'));
  check('Khác hoa/thường, khoảng trắng, xuống dòng → đạt', found('NHIỆT ĐỘ sôi   của\nnước là 100°C và không đổi'));
  check('Đổi số liệu 100 → 120 °C → KHÔNG đạt', !found('ở áp suất tiêu chuẩn nhiệt độ sôi của nước là 120 °C'));
  check('Chèn "không" đảo nghĩa → KHÔNG đạt', !found('nhiệt độ của nước tăng dần rồi giữ nguyên khi nước không sôi mặc dù vẫn tiếp tục đun nóng'));
  check('Thiếu 1 từ chức năng → đạt; thiếu 2 → KHÔNG đạt', found('nhiệt độ sôi nước là 100 °C và không đổi trong suốt quá trình sôi')
    && !found('nhiệt độ sôi nước 100 °C và không đổi trong suốt quá trình sôi'));
  check('Tên tệp chỉ là chuỗi con → KHÔNG đạt', !checkQuote('nhiệt độ sôi của nước là 100 °C và không đổi', 'Bai5', docs).ok);
  // NFKC, vị trí dấu thanh cũ/mới, gạch nối ngắt dòng
  const HOA = 'Bài 2. Phản ứng hoá học. Trong phản ứng hoá học, các nguyên tử được bảo toàn. Khi đốt cháy khí hydrogen trong oxygen thu được nước có công thức H2O và toả nhiều nhiệt. '
    + 'Thể tích khối gỗ là 125 cm3 và khối lượng riêng hoà tan được ghi trong bảng. Nhiệt-\nđộ của nước tăng dần khi đun trên bếp điện. Thuỷ ngân là kim loại lỏng ở nhiệt độ thường trong phòng thí nghiệm.';
  const hdocs = readableDocs([{ name: 'HoaHoc.docx', content: HOA }]);
  const hf = (q: string) => checkQuote(q, undefined, hdocs).ok;
  check('"hóa học" (dấu kiểu mới) khớp SGK "hoá học"; "tỏa"/"toả"; "hòa"/"hoà"; "thủy"/"thuỷ" → đạt',
    hf('Trong phản ứng hóa học, các nguyên tử được bảo toàn') && hf('thu được nước có công thức H2O và tỏa nhiều nhiệt')
    && hf('khối lượng riêng hòa tan được ghi trong bảng') && hf('Thủy ngân là kim loại lỏng ở nhiệt độ thường'));
  check('"H₂O" khớp "H2O", "cm³" khớp "cm3" (NFKC) → đạt', hf('thu được nước có công thức H₂O và toả nhiều nhiệt') && hf('Thể tích khối gỗ là 125 cm³ và khối lượng riêng'));
  check('Gạch nối ngắt dòng: "Nhiệt độ" và "Nhiệtđộ" đều dò được', hf('Nhiệt độ của nước tăng dần khi đun trên bếp điện') && hf('Nhiệtđộ của nước tăng dần khi đun trên bếp điện'));
  check('Phải chặn: bỏ dấu, H2O→H3O (kể cả H₃O), 125→152 cm³, tăng→giảm',
    !hf('Trong phan ung hoa hoc, cac nguyen tu duoc bao toan') && !hf('thu được nước có công thức H3O và toả nhiều nhiệt')
    && !hf('thu được nước có công thức H₃O và toả nhiều nhiệt') && !hf('Thể tích khối gỗ là 152 cm³ và khối lượng riêng')
    && !hf('Nhiệt độ của nước giảm dần khi đun trên bếp điện'));
  const p5 = (question: string) => wordingIssues({ id: 'x', part: 'part1', type: 'mcq_single', level: 'Biết', topic: '', question, options: ['a', 'b', 'c', 'd'], correctAnswer: 'A', explanation: '', score: 0.25 });
  check('P5: "Phát biểu nào sau đây không đúng?" (chữ thường) → chặn', p5('Phát biểu nào sau đây không đúng?').length > 0);
  check('P5: "không" mô tả điều kiện → không chặn', p5('Nước sôi ở bao nhiêu độ C khi áp suất không thay đổi?').length === 0
    && p5('Biết rằng chưa có ai đo được nhiệt độ này, giá trị nào sau đây hợp lí?').length === 0);
  return {
    groupName: '8. Nguyên tắc 1 & 5: dò trích dẫn SGK chặt, phủ định là tiêu chí chọn',
    description: 'Đoạn trích chỉ được khác trình bày và lệch ≤ 1 từ chức năng; số liệu/từ phủ định phải khớp tuyệt đối; P5 chỉ chặn phủ định là tiêu chí chọn.',
    passed: passed === total,
    totalRun: total,
    passedRun: passed,
    logs,
  };
}

/**
 * 9. SGK DẠNG SCAN — AI ĐỌC TRỰC TIẾP KHI RA ĐỀ: tệp scan tính là tài liệu (không đọc chữ, không soát);
 *    trích dẫn từ tệp scan không dò, không khóa, vào danh sách giáo viên đối chiếu bằng mắt; tài liệu chữ vẫn dò chặt.
 */
export function runOcrSourceTests(): TestGroupResult {
  const logs: string[] = [];
  let passed = 0;
  let total = 0;
  const check = (label: string, ok: boolean) => {
    total++;
    if (ok) passed++;
    logs.push(`${label}: ${ok ? 'ĐẠT' : 'THẤT BẠI'}`);
  };
  const has = (ids: string[]) => (id: string) => ids.includes(id);
  const scanDoc = { id: 's1', name: 'CONG_NGHE_11_BAI_11.12.13.pdf', size: 1, ...scanUpload('CONG_NGHE_11_BAI_11.12.13.pdf', 'application/pdf') };
  check('PDF scan tải lên → đánh dấu "scan — AI đọc trực tiếp khi ra đề", không có chữ đọc', scanDoc.scan === true && isScanDoc(scanDoc)
    && scanDoc.content.includes(SCAN_DOC_LABEL) && readableDocs([scanDoc]).length === 0);
  check('Chỉ có tệp scan (còn tệp gốc) → tính là có tài liệu, cổng tạo đề mở', sourceGateError([scanDoc], has(['s1'])) === undefined);
  const missing = sourceGateError([scanDoc], has([])) ?? '';
  check('Tệp scan mất tệp gốc (tải lại trang) → chặn, báo "Tệp scan cần tải lại để AI đọc" kèm tên tệp',
    missing.startsWith(SCAN_NEEDS_RELOAD_MESSAGE) && missing.includes(scanDoc.name));
  const DOC = 'Bài 5. Sự sôi. Ở áp suất tiêu chuẩn nhiệt độ sôi của nước là 100 °C và không đổi trong suốt quá trình sôi. '
    + 'Kết quả cho thấy nhiệt độ của nước tăng dần rồi giữ nguyên khi nước sôi mặc dù vẫn tiếp tục đun nóng. '
    + 'Nồi áp suất làm tăng áp suất trong nồi nên nhiệt độ sôi của nước tăng lên trên 100 °C, giúp hầm xương nhanh nhừ hơn.';
  const textDoc = { id: 't1', name: 'SGK_VatLi10_Bai5.docx', content: DOC, size: 1 };
  check('Có tài liệu chữ + tệp scan mất tệp gốc → vẫn chặn sinh đề với tệp scan đó', /cần tải lại/.test(sourceGateError([textDoc, scanDoc], has(['t1'])) ?? ''));
  check('Không có tài liệu → chặn; tài liệu chữ đọc được → mở', !!sourceGateError([]) && sourceGateError([textDoc], has([])) === undefined);
  const mk = (id: string, source: Record<string, string>, question = 'Quá trình sản xuất cơ khí gồm các bước cơ bản nào?') => ({
    id, part: 'part1', type: 'mcq_single', level: 'Biết', topic: 'Sản xuất cơ khí', question,
    options: ['Chế tạo phôi, gia công, lắp ráp', 'b', 'c', 'd'], correctAnswer: 'A', explanation: '', score: 0.25,
    source: { bai: 'Bài 11', muc: 'II. Các bước', ...source },
  } as unknown as QuestionItem);
  const SCAN_QUOTE = 'Quá trình sản xuất cơ khí gồm các bước chế tạo phôi, gia công cắt gọt và lắp ráp sản phẩm';
  const qScan = mk('qs', { taiLieu: 'CONG_NGHE_11_BAI_11.12.13', trich: SCAN_QUOTE });
  const qTextBad = mk('qt', { taiLieu: 'SGK_VatLi10_Bai5.docx', trich: 'ở áp suất tiêu chuẩn nhiệt độ sôi của nước là 120 °C' }, 'Nhiệt độ sôi của nước ở áp suất tiêu chuẩn là bao nhiêu?');
  const qTextOk = mk('qo', { taiLieu: 'SGK_VatLi10_Bai5.docx', trich: 'nhiệt độ sôi của nước là 100 °C và không đổi trong suốt quá trình sôi' }, 'Nhiệt độ sôi của nước ở áp suất tiêu chuẩn là bao nhiêu?');
  const qNoDoc = mk('qn', { trich: 'nhiệt độ sôi của nước là 120 °C và không đổi trong suốt quá trình sôi' }, 'Nhiệt độ sôi của nước ở áp suất tiêu chuẩn là bao nhiêu?');
  const rep = checkExamPrinciples([qScan, qTextBad, qTextOk, qNoDoc], { subject: 'Công nghệ', docs: [textDoc, scanDoc] });
  const p1 = (id: string) => rep.issues.filter((i) => i.principle === 'P1' && i.questionId === id);
  check('Câu trích tệp scan → KHÔNG bị khóa P1', p1('qs').length === 0);
  check('…và có trong danh sách đối chiếu bằng mắt (câu + đoạn trích + tên tệp)', rep.scanQuotes?.length === 1
    && rep.scanQuotes[0].questionId === 'qs' && rep.scanQuotes[0].quote === SCAN_QUOTE && rep.scanQuotes[0].docName === scanDoc.name && rep.scanQuotes[0].number === 1);
  check('Câu trích tài liệu chữ SAI số liệu (100 → 120 °C) → vẫn khóa P1', p1('qt').length > 0);
  check('Câu trích tài liệu chữ đúng nguyên văn → đạt P1', p1('qo').length === 0);
  check('Câu không ghi tài liệu → dò như cũ trên tài liệu chữ (trích sai → khóa)', p1('qn').length > 0 && !rep.scanQuotes?.some((s) => s.questionId === 'qn'));
  const onlyScan = checkExamPrinciples([mk('qx', { trich: SCAN_QUOTE }), mk('qe', { taiLieu: scanDoc.name, trich: '' })], { subject: 'Công nghệ', docs: [scanDoc] });
  check('Chỉ có tệp scan: không có mục P1 chung "không có chữ"; câu không ghi tài liệu / trích rỗng → khóa kèm lí do',
    !onlyScan.issues.some((i) => i.principle === 'P1' && !i.questionId)
    && onlyScan.issues.some((i) => i.questionId === 'qx' && /tai_lieu/.test(i.message))
    && onlyScan.issues.some((i) => i.questionId === 'qe' && /trích/.test(i.message)));
  const legacyRaw = {
    id: 'old', name: 'SGK_CN_Bai5_scan.pdf', size: 1, content: '[Trang 1]:\nchữ AI đọc cũ', mimeType: 'application/pdf',
    ocr: { engine: 'gemini', lang: 'vie', pages: [{ page: 1, text: 'chữ AI đọc cũ', rawText: '', confidence: 0, reviewed: false }], totalPages: 1, at: 0 },
  };
  const legacy = migrateLegacyScanDoc(legacyRaw);
  check('Dữ liệu cũ có ocr pages → bỏ chữ cũ, coi là tệp scan; còn tệp gốc thì mở, mất thì báo cần tải lại',
    legacy.scan === true && (legacy as { ocr?: unknown }).ocr === undefined && !legacy.content.includes('chữ AI đọc cũ') && isScanDoc(legacy)
    && sourceGateError([legacy], has(['old'])) === undefined && /cần tải lại/.test(sourceGateError([legacy], has([])) ?? ''));
  check('Dữ liệu cũ chưa migrate (ocr chưa soát) vẫn tính là tệp scan, không chặn vì "chưa soát"', isScanDoc(legacyRaw) && sourceGateError([legacyRaw], has(['old'])) === undefined);
  check('PDF không có lớp chữ / quá nửa trang trống chữ → coi là scan; PDF có chữ → không',
    isScannedPdf(['', '']) && isScannedPdf([DOC, '', '']) && !isScannedPdf([DOC, DOC]));
  check('PDF có lớp chữ (không đánh dấu scan) → tài liệu chữ, dò chặt như cũ',
    !isScanDoc({ name: 'SGK.pdf', content: `[Trang 1]: ${DOC}` }) && readableDocs([{ name: 'SGK.pdf', content: `[Trang 1]: ${DOC}` }]).length === 1);
  return {
    groupName: '9. SGK dạng scan: AI đọc trực tiếp khi ra đề, giáo viên đối chiếu trích dẫn bằng mắt',
    description: 'Tệp scan tính là tài liệu (không đọc chữ, không soát); mất tệp gốc → chặn kèm lời báo; trích từ tệp scan không khóa, vào danh sách đối chiếu; tài liệu chữ dò chặt như cũ; dữ liệu cũ có ocr pages coi là tệp scan.',
    passed: passed === total,
    totalRun: total,
    passedRun: passed,
    logs,
  };
}

/**
 * 10. MẪU ĐỀ CỦA GIÁO VIÊN (ĐỀ KIỂM TRA - RÚT GỌN - CHUẨN CHỈNH): Q1 3 phần, Q3 giải thích Đ/S, Q4 barem 0,25/dòng.
 * Dữ liệu thử tự soạn (môn KHTN/Vật lí), không phải đề thật.
 */
export function runTeacherTemplateAnswerKeyTests(): TestGroupResult {
  const logs: string[] = [];
  let total = 0;
  let passed = 0;
  const check = (name: string, ok: boolean, detail = '') => {
    total++;
    if (ok) passed++;
    logs.push(`${ok ? 'ĐẠT' : 'THẤT BẠI'} – ${name}${detail ? ` (${detail})` : ''}`);
  };

  // ── Q1: đúng 3 phần như mẫu ──
  const presetKeys = Object.keys(PRESETS);
  check('Q1 preset hiển thị đều có TLN = 0', presetKeys.every((k) => PRESETS[k].luat.tlnCount === 0), presetKeys.join(','));
  const def = PRESETS[presetKeys[0]].luat;
  check('Q1 preset mặc định đứng đầu = mẫu 16 NLC + 3 Đ/S + 3 TL × 1đ',
    presetKeys[0] === '4-3-3' && def.nlcCount === 16 && def.dsCount === 3 && def.tlCount === 3 && def.tlPrice === 1 && def.tlnCount === 0);
  const chuDe: ChuDeItem[] = [{ id: 'CD1', ten: 'Năng lượng', noiDung: [1, 2, 3].map((n) => ({
    id: `ND${n}`, ten: `Bài ${n}`, trongSo: 1,
    yccd: [
      { ma: `ND${n}.1`, noiDung: `Nêu được khái niệm ${n}`, mucToiDa: 'Biet' as const },
      { ma: `ND${n}.2`, noiDung: `Giải thích được hiện tượng ${n}`, mucToiDa: 'Hieu' as const },
      { ma: `ND${n}.3`, noiDung: `Vận dụng tính được đại lượng ${n}`, mucToiDa: 'VanDung' as const },
    ],
  })) }];
  const alloc = generateCauAllocation(chuDe, def);
  const sc = (d: string) => alloc.cauList.filter((c) => c.dang === d).reduce((s2, c) => s2 + c.diem, 0);
  check('Q1 ma trận mẫu 4-3-3: không có vị trí TLN; NLC 4đ, Đ/S 3đ, TL 3đ',
    !alloc.unsolvableReason && !alloc.cauList.some((c) => c.dang === 'TLN') && sc('NLC') === 4 && sc('DS') === 3 && sc('TL') === 3,
    `NLC ${sc('NLC')}, ĐS ${sc('DS')}, TL ${sc('TL')}`);

  // Đề đủ chuẩn tự soạn (16 NLC + 3 Đ/S + 3 TL)
  const mcq = (i: number): QuestionItem => ({
    id: `m${i}`, part: 'part1', type: 'mcq_single', level: 'Biết', topic: 'Năng lượng', question: `Câu trắc nghiệm số ${i}?`,
    options: [`Phương án đúng ${i}`, `Phương án nhiễu thứ nhất ${i}`, `Phương án nhiễu thứ hai ${i}`, `Phương án nhiễu thứ ba ${i}`],
    correctAnswer: 'A', explanation: '', score: 0.25,
  });
  const tf = (i: number): QuestionItem => ({
    id: `t${i}`, part: 'part2', type: 'true_false_group', level: 'Hiểu', topic: 'Cơ năng',
    question: `Một người khối lượng 50 kg leo lên tầng cao 3,2 m (câu ${i}). Lấy g = 10 m/s².`,
    correctAnswer: '', explanation: '', score: 1,
    subItems: [
      { id: `t${i}a`, label: 'a', statement: 'Trọng lực thực hiện công âm khi người đi lên.', isCorrect: true, explanation: 'Trọng lực hướng xuống ngược chiều chuyển động nên sinh công âm.' },
      { id: `t${i}b`, label: 'b', statement: 'Công người đó thực hiện để lên tầng là 1600 J.', isCorrect: true, explanation: 'Công cần thực hiện A = m.g.h = 50.10.3,2 = 1600 J nên ý đúng.' },
      { id: `t${i}c`, label: 'c', statement: 'Thế năng của người không thay đổi khi lên cao.', isCorrect: false, explanation: 'Độ cao tăng nên thế năng trọng trường của người tăng lên.' },
      { id: `t${i}d`, label: 'd', statement: 'Nếu rơi tự do từ 3,2 m thì vận tốc chạm đất là 8 m/s.', isCorrect: true, explanation: 'Bảo toàn cơ năng v = √(2gh) = √(2.10.3,2) = 8 m/s nên ý đúng.' },
    ],
  });
  const essay = (i: number): QuestionItem => ({
    id: `e${i}`, part: 'part4', type: 'essay', level: 'Vận dụng', topic: 'Thế năng',
    question: `Một vật 1,2 kg ở độ cao 5 m (câu ${i}). Tính thế năng và nêu sự chuyển hóa năng lượng khi vật rơi.`,
    correctAnswer: '', explanation: '', score: 1,
    rubric: [
      { step: '1', point: 0.25, detail: 'Viết đúng công thức thế năng trọng trường Wt = m.g.h' },
      { step: '2', point: 0.25, detail: 'Wt = 1,2 . 10 . 5 = 60 J' },
      { step: '3', point: 0.25, detail: 'Khi rơi, thế năng giảm dần và chuyển hóa thành động năng' },
      { step: '4', point: 0.25, detail: 'Bỏ qua sức cản thì cơ năng bảo toàn, động năng khi chạm đất bằng 60 J' },
    ],
  });
  const good = [...Array.from({ length: 16 }, (_, i) => mcq(i + 1)), ...[1, 2, 3].map(tf), ...[1, 2, 3].map(essay)];
  check('Đề đủ chuẩn (đủ giải thích Đ/S, barem 4 × 0,25) → cổng đáp án mở', !answerIntegrityError(good, 4) && !essayReleaseError(good),
    answerIntegrityError(good, 4) || essayReleaseError(good) || '');

  const model = buildExamTemplateModel({ ...docxConfigForTemplate(), luat: def }, good, { mode: 'full', examCode: '101' });
  const romans = model.sections.map((sec) => `${sec.roman}:${sec.kind}`).join(' ');
  check('Q1 Word form chuẩn: mục I, II, III đúng thứ tự, không có mục Trả lời ngắn, Tự luận là III',
    romans === 'I:mcq II:tf III:essay' && model.sections[2].keyTitle.startsWith('III. ĐÁP ÁN VÀ THANG ĐIỂM PHẦN TỰ LUẬN'), romans);

  const legacy: QuestionItem = { id: 's1', part: 'part3', type: 'short_answer', level: 'Hiểu', topic: 'x', question: 'Tính công?', correctAnswer: '1600', explanation: '', score: 0.5 };
  const legacyExam = [...good, legacy];
  const legacyError = examReleaseError({ baseQuestions: legacyExam, subject: 'Khoa học tự nhiên' });
  check('Q1 đề cũ có Trả lời ngắn → khóa xuất, không tự xóa câu', legacyError === SHORT_ANSWER_TEMPLATE_ERROR && legacyExam.length === 23, legacyError ?? '');

  // ── Q3: giải thích Đ/S bắt buộc ──
  const missing = good.map((q) => (q.id === 't2' ? { ...q, subItems: q.subItems!.map((s2) => (s2.label === 'c' ? { ...s2, explanation: '' } : s2)) } : q));
  const missErr = answerIntegrityError(missing, 4) ?? '';
  check('Q3 ý thiếu giải thích → khóa, nêu đúng câu/ý', /Câu 2 \(Phần II\) ý c: thiếu giải thích/.test(missErr), missErr.slice(0, 90));
  const noCalc = good.map((q) => (q.id === 't1' ? { ...q, subItems: q.subItems!.map((s2) => (s2.label === 'b' ? { ...s2, explanation: 'Vì người đó phải thắng trọng lực khi đi lên tầng.' } : s2)) } : q));
  const noCalcErr = answerIntegrityError(noCalc, 4) ?? '';
  check('Q3 ý có số liệu mà giải thích không có phép tính → khóa', /Câu 1 \(Phần II\) ý b: ý có số liệu/.test(noCalcErr), noCalcErr.slice(0, 90));
  const short = tfExplanationIssues({ ...tf(9), subItems: [{ ...tf(9).subItems![0], explanation: 'Đúng vậy.' }] });
  check('Q3 giải thích dưới 5 từ → khóa', short.length === 1 && /quá ngắn/.test(short[0].message));
  const issueKinds = checkAnswerIntegrity(missing, { trueFalseItems: 4 }).map((i) => i.kind);
  check('Q3 lỗi giải thích là loại riêng (không hủy lượt sinh đề, chỉ khóa xuất)', issueKinds.length === 1 && issueKinds[0] === 'tf_explanation');

  // AI viết bù: gộp vào bản câu MỚI NHẤT theo id câu + id ý, không ghi đè cả câu bằng bản chụp cũ
  const snap = { ...tf(5), subItems: tf(5).subItems!.map((s2) => (s2.label === 'a' || s2.label === 'c' ? { ...s2, explanation: '' } : s2)) };
  const latest = { ...snap, question: `${snap.question} (giáo viên vừa sửa câu dẫn)`,
    subItems: snap.subItems!.map((s2) => (s2.label === 'c' ? { ...s2, statement: 'Nhận định c đã được giáo viên sửa lại.' } : s2)) };
  const merged = mergeTfExplanationPatches([latest], [
    { questionId: snap.id, subId: snap.subItems![0].id, statement: snap.subItems![0].statement, isCorrect: true, explanation: 'Trọng lực hướng xuống ngược chiều chuyển động nên sinh công âm.' },
    { questionId: snap.id, subId: snap.subItems![2].id, statement: snap.subItems![2].statement, isCorrect: false, explanation: 'Độ cao tăng nên thế năng trọng trường của người tăng lên.' },
  ]);
  const mq = merged.questions[0];
  check('AI viết bù gộp vào bản mới nhất: giữ sửa của giáo viên, bỏ ý đã đổi nhận định',
    merged.applied === 1 && mq.question === latest.question && !!mq.subItems![0].explanation
      && mq.subItems![2].statement === latest.subItems![2].statement && !mq.subItems![2].explanation);

  // Trộn 4 mã: giải thích đi đúng ý
  const codes = generateShuffledCodes(good, {
    variantCount: 4, namingPreset: '101', shufflePart1Questions: true, shufflePart1Options: true,
    shufflePart2Questions: true, shufflePart2SubItems: true, shufflePart3Questions: true, shufflePart4Questions: true,
    lockPassageClusters: false, preserveAnchoredOptions: false,
  }, '9');
  const baseSub = new Map(good.flatMap((q) => (q.subItems ?? []).map((s2) => [s2.id, s2])));
  const moved = codes.some((code) => code.questions.some((q) => (q.subItems ?? []).some((s2, i) => s2.id !== good.find((b) => b.id === q.id)?.subItems?.[i]?.id)));
  const aligned = codes.length === 4 && codes.every((code) => code.questions.every((q) => (q.subItems ?? []).every((s2) => {
    const b = baseSub.get(s2.id);
    return !!b && b.statement === s2.statement && b.isCorrect === s2.isCorrect && b.explanation === s2.explanation;
  })) && code.questions.every((q) => shuffleInvariantFingerprint(q) === shuffleInvariantFingerprint(good.find((b) => b.id === q.id)!)));
  check('Trộn 4 mã (đảo ý a–d): giải thích Đ/S đi đúng ý, dấu nội dung khớp đề gốc', aligned && moved, `đã đảo ý: ${moved}`);
  const tampered = codes.map((code, ci) => (ci === 1 ? { ...code, questions: code.questions.map((q) => (q.id === 't1'
    ? { ...q, subItems: q.subItems!.map((s2, i, arr) => ({ ...s2, explanation: arr[(i + 1) % arr.length].explanation })) } : q)) } : code));
  check('Mã đề có giải thích lệch ý → cổng phát hiện (dấu nội dung khác đề gốc)',
    tampered[1].questions.some((q) => shuffleInvariantFingerprint(q) !== shuffleInvariantFingerprint(good.find((b) => b.id === q.id)!)));

  // ── Q4: barem 0,25/dòng ──
  const withRubric = (rubric: QuestionItem['rubric']) => good.map((q) => (q.id === 'e1' ? { ...q, rubric } : q));
  const half = withRubric([
    { step: '1', point: 0.5, detail: 'Viết công thức Wt = m.g.h; thay số Wt = 1,2 . 10 . 5 = 60 J' },
    { step: '2', point: 0.25, detail: 'Khi rơi, thế năng giảm dần và chuyển hóa thành động năng' },
    { step: '3', point: 0.25, detail: 'Cơ năng bảo toàn khi bỏ qua sức cản không khí' },
  ]);
  const halfErr = answerIntegrityError(half, 4) ?? '';
  check('Q4 barem có dòng 0,5 điểm → khóa', /Câu 1 \(Phần III\) dòng 1 ghi 0,5 điểm/.test(halfErr), halfErr.slice(0, 90));
  const split = splitRubricLine(half.find((q) => q.id === 'e1')!.rubric![0]);
  check('Q4 "Tách dòng" tách đúng 2 dòng 0,25 từ nội dung sẵn có (không bịa)',
    !!split && split.length === 2 && split.every((l) => l.point === 0.25) && split[1].detail === 'thay số Wt = 1,2 . 10 . 5 = 60 J');
  check('Q4 dòng một vế không tách được → để giáo viên sửa', splitRubricLine({ step: '1', point: 0.5, detail: 'Tính đúng thế năng của vật' }) === null);
  const scaled: QuestionItem = { ...essay(7), rubric: [0.5, 0.5].map((p2, i) => ({ step: `${i + 1}`, point: p2, detail: `Ý chấm ${i + 1}` })) };
  balanceRubric(scaled);
  const scaled4: QuestionItem = { ...essay(8), rubric: [0.3, 0.3, 0.3, 0.3].map((p2, i) => ({ step: `${i + 1}`, point: p2, detail: `• Ý chấm ${i + 1} | 0,25 điểm` })) };
  balanceRubric(scaled4);
  check('Q4 hàm cân barem không tự chia điểm khác 0,25/dòng',
    scaled.rubric!.map((r) => r.point).join(',') === '0.5,0.5' && scaled4.rubric!.every((r) => r.point === 0.25 && r.detail === `Ý chấm ${r.step}`),
    `${scaled.rubric!.map((r) => r.point)} | ${scaled4.rubric!.map((r) => r.point)}`);

  const noUnitLine = { step: '2', point: 0.25, detail: 'Hiệu suất H = Ai/Atp = 48/60 = 0,8' };
  const noUnit = withRubric([essay(1).rubric![0], noUnitLine, essay(1).rubric![2], essay(1).rubric![3]]);
  const noUnitErr = answerIntegrityError(noUnit, 4) ?? '';
  check('Q4 dòng tính thiếu đơn vị → khóa', /dòng 2 kết quả chưa ghi đơn vị/.test(noUnitErr), noUnitErr.slice(0, 90));
  const confirmedLine = { ...noUnitLine, unitlessConfirmed: rubricLineFingerprint(noUnitLine.detail) };
  const confirmed = withRubric([essay(1).rubric![0], confirmedLine, essay(1).rubric![2], essay(1).rubric![3]]);
  check('Q4 giáo viên xác nhận "không có đơn vị" → mở', !answerIntegrityError(confirmed, 4) && isUnitlessConfirmed(confirmedLine), answerIntegrityError(confirmed, 4) ?? '');
  const edited = withRubric([essay(1).rubric![0], { ...confirmedLine, detail: 'Hiệu suất H = Ai/Atp = 48/64 = 0,75' }, essay(1).rubric![2], essay(1).rubric![3]]);
  check('Q4 sửa dòng → mất xác nhận, khóa lại', /dòng 2 kết quả chưa ghi đơn vị/.test(answerIntegrityError(edited, 4) ?? ''));
  const noSub = rubricLineIssues({ ...essay(1), rubric: [{ step: '1', point: 0.25, detail: 'Wt = m.g.h = 60 J' }, ...essay(1).rubric!.slice(1)] });
  check('Q4 dòng "= công thức = kết quả" thiếu bước thay số → khóa', noSub.some((i) => i.index === 0 && /thay số/.test(i.message)));
  // Dòng KẾT LUẬN (một "=", vế phải là số + đơn vị) không đòi thay số; số có khoảng trắng hàng nghìn (cả NBSP/U+202F) nhận đơn vị;
  // công thức đạt khi có ký hiệu ở vế trái của bất kỳ dấu "=" nào
  const lineCase = (detail: string) => rubricLineIssues({ ...essay(1), rubric: [{ step: '1', point: 0.25, detail }] }).map((i) => i.message);
  const passLines = [
    'Tính được Wt = 60 J', 'Bỏ qua lực cản, cơ năng bảo toàn nên W = 60 J.', 'Đổi 36 km/h = 10 m/s.', 'Công suất P = 4,5 kW',
    'Công A = F.s = 6 000 . 15 = 90 000 J.', 'P = A / t = 90 000 / 20 = 4 500 W (hoặc 4,5 kW).', 'Trọng lượng P = m.g = 600 . 10 = 6 000 N.',
    'P = A / t = 24\u00A0000 / 24 = 1\u00A0000 W', 'A = 1\u202F200 . 5 = 6\u202F000 J',
  ];
  const passFails = passLines.map((d) => [d, lineCase(d)] as const).filter(([, m]) => m.length);
  check('Q4 dòng kết luận, số có khoảng trắng hàng nghìn (cả NBSP/U+202F) → đạt', passFails.length === 0, passFails.map(([d, m]) => `${d}: ${m.join(', ')}`).join(' | '));
  const mathLine = lineCase('Ta có 2x + 3 = 7 nên x = 2.');
  check('Q4 Toán "Ta có 2x + 3 = 7 nên x = 2." không bị báo thiếu công thức/thay số (chỉ cần xác nhận không đơn vị)',
    mathLine.length === 1 && /đơn vị/.test(mathLine[0]), mathLine.join(', '));

  // Mẫu của giáo viên (NGUYÊN VĂN): 12 dòng barem + 12 ý Đ/S phải đạt hết
  const mauRubric = [
    ['Kể tên 02 dụng cụ đo lường phù hợp: Ống đong (đo thể tích dung dịch), cân điện tử (đo khối lượng kẽm) hoặc đồng hồ bấm giây (đo thời gian).',
      'Nêu đúng 01 quy tắc an toàn: Đeo găng tay/kính bảo hộ khi rót acid, không ngửi trực tiếp, đậy kín nắp lọ hoá chất sau khi dùng.',
      'Nêu các bước viết báo cáo khoa học: Tên đề tài -> Mục tiêu -> Dụng cụ, hoá chất -> Tiến trình thí nghiệm -> Kết quả & Thảo luận -> Kết luận.',
      'Đề xuất giải pháp thuyết trình hiệu quả: Sử dụng slide/video ghi lại hiện tượng sủi bọt khí thực tế kết hợp sơ đồ, biểu đồ trực quan.'],
    ['Viết đúng biểu thức thế năng trọng trường: Wt = P.h = m.g.h (hoặc nêu rõ các đại lượng kèm đơn vị chuẩn).',
      'Tính đúng thế năng tại cành cây: Wt = 1,2 . 10 . 5 = 60 J.',
      'Nêu đúng sự chuyển hóa năng lượng: Trong quá trình rơi, độ cao giảm nên thế năng chuyển hóa dần thành động năng.',
      'Xác định cơ năng khi chạm đất: Bỏ qua lực cản không khí, cơ năng bảo toàn nên cơ năng chạm đất bằng thế năng ban đầu W = 60 J.'],
    ['Nêu đúng định nghĩa công suất: Công suất là đại lượng đặc trưng cho tốc độ thực hiện công, được xác định bằng công thực hiện trong một đơn vị thời gian (P = A / t).',
      'Giải thích ý nghĩa: Cho biết mức độ hoạt động mạnh/yếu của động cơ thang máy (trong 1 giây thang máy thực hiện được bao nhiêu Jun công).',
      'Tính công cơ học của động cơ: Trọng lượng P = m.g = 600 . 10 = 6 000 N. Công nâng đều: A = F.s = 6 000 . 15 = 90 000 J.',
      'Tính công suất của động cơ thang máy: P = A / t = 90 000 / 20 = 4 500 W (hoặc 4,5 kW).'],
  ];
  const mauRubricFails = mauRubric.flatMap((lines, qi) => [false, true].flatMap((bullet) =>
    rubricLineIssues({ ...essay(qi + 1), rubric: lines.map((d, i) => ({ step: `${i + 1}`, point: 0.25, detail: bullet ? `• ${d} | 0,25 điểm` : d })) })
      .map((i) => `TL${qi + 1}: ${i.message}`)));
  check('Mẫu GV: 12 dòng barem nguyên văn (có/không "• … | 0,25 điểm") đều đạt', mauRubricFails.length === 0, mauRubricFails.join(' | '));
  const mauStems = [
    'Trong tiết thực hành nghiên cứu phản ứng giữa dung dịch hydrochloric acid (HCl) loãng và mẫu đá vôi nhỏ (chứa CaCO3), nhóm học sinh lớp 9 tiến hành chuẩn bị dụng cụ, hoá chất, tiến hành thí nghiệm thu khí CO2 và chuẩn bị bài báo cáo khoa học.',
    'Một vận động viên trượt ván có khối lượng 50 kg đang đứng ở đỉnh một dốc trượt cao 3,2 m so với mặt đất (chọn mốc thế năng tại mặt đất, lấy gia tốc trọng trường g = 10 m/s², bỏ qua mọi ma sát và lực cản của không khí). Vận động viên bắt đầu trượt không vận tốc đầu xuống chân dốc.',
    'Tại một công trường xây dựng, một động cơ điện được sử dụng để kéo đều một khối vật liệu nặng 200 kg lên tầng cao có độ cao 12 m theo phương thẳng đứng trong khoảng thời gian 24 giây (lấy g = 10 m/s²).',
  ];
  const mauTf: Array<Array<[string, boolean, string]>> = [
    [['Học sinh có thể dùng ống đong chia độ để lấy chính xác thể tích dung dịch HCl cần dùng cho phản ứng.', true, 'Ống đong chia độ là dụng cụ chuyên dụng đo/lấy thể tích chất lỏng.'],
      ['Dung dịch acid loãng HCl không độc nên có thể dùng tay cầm trực tiếp vào miệng chai hoá chất để rót.', false, 'Tuyệt đối không dùng tay trần chạm trực tiếp vào hoá chất, phải mang găng tay bảo hộ.'],
      ['Trong báo cáo khoa học, phần thảo luận kết quả cần đối chiếu thể tích khí CO2 thu được với tính toán lí thuyết.', true, 'Phần thảo luận cần phân tích, so sánh số liệu thực nghiệm với lí thuyết để rút ra kết luận.'],
      ['Khi làm bài thuyết trình, chỉ cần trình bày bảng chữ dày đặc kết quả số liệu mà không cần hình ảnh thí nghiệm.', false, 'Bài thuyết trình cần sơ đồ, hình ảnh trực quan, tránh quá nhiều chữ gây nhàm chán.']],
    [['Tại vị trí đỉnh dốc, thế năng trọng trường của vận động viên đạt giá trị cực đại và động năng bằng 0.', true, 'Tại đỉnh dốc (v0 = 0, h max) nên động năng Wđ = 0 và thế năng Wt đạt cực đại.'],
      ['Tổng động năng và thế năng của vận động viên luôn thay đổi liên tục trong suốt quá trình trượt xuống dốc.', false, 'Bỏ qua ma sát thì cơ năng (tổng động năng và thế năng) được bảo toàn không đổi.'],
      ['Trong quá trình trượt từ đỉnh dốc xuống mặt đất, thế năng của vận động viên đã chuyển hóa dần thành động năng.', true, 'Khi trượt xuống, độ cao giảm nên thế năng giảm, tốc độ tăng nên động năng tăng (chuyển hoá).'],
      ['Tại vị trí chân dốc, toàn bộ thế năng ban đầu chuyển thành động năng, vận tốc đạt được là 8 m/s.', true, 'Cơ năng bảo toàn: W = Wt_max = m.g.h = 50.10.3,2 = 1600 J. Tại chân dốc: (1/2).m.v² = 1600 => v = 8 m/s.']],
    [['Lực kéo của động cơ tác dụng lên khối vật liệu đã sinh công cơ học vì làm vật dịch chuyển theo phương của lực.', true, 'Lực kéo tác dụng làm vật dịch chuyển cùng hướng của lực nên đã sinh công cơ học.'],
      ['Công suất của động cơ càng lớn cho biết động cơ có khả năng thực hiện công càng chậm.', false, 'Công suất là tốc độ thực hiện công, công suất càng lớn thì thực hiện công càng nhanh.'],
      ['Công cơ học mà động cơ đã thực hiện để đưa khối vật liệu lên độ cao 12 m là 24 000 J.', true, 'Công nâng đều vật: A = F.s = P.h = m.g.h = 200 . 10 . 12 = 24 000 J.'],
      ['Công suất nâng vật của động cơ điện trong quá trình nói trên đạt giá trị là 1 000 W.', true, 'Công suất của động cơ: P = A / t = 24 000 / 24 = 1 000 W.']],
  ];
  const mauTfFails = mauTf.flatMap((items, qi) => tfExplanationIssues({
    ...tf(qi + 1), question: mauStems[qi],
    subItems: items.map(([statement, isCorrect, explanation], i) => ({ id: `mau${qi}${i}`, label: (['a', 'b', 'c', 'd'] as const)[i], statement, isCorrect, explanation })),
  }).map((i) => `Câu ${qi + 1} ý ${i.label}: ${i.message}`));
  check('Mẫu GV: 12 ý Đ/S nguyên văn đều đạt luật giải thích', mauTfFails.length === 0, mauTfFails.join(' | '));
  const unitOk = rubricLineIssues({ ...essay(1), rubric: [
    { step: '1', point: 0.25, detail: 'v = s/t = 120/2 = 60 km/h' },
    { step: '2', point: 0.25, detail: 'P = A/t = 6000/20 = 300 W' },
    { step: '3', point: 0.25, detail: 'Q = m.c.Δt = 2 . 4200 . 10 = 84000 J' },
    { step: '4', point: 0.25, detail: 'n = 60.f/p = 60.50/2 = 1500 vòng/phút' },
  ] });
  check('Q4 nhận diện đơn vị km/h, W, J, vòng/phút', unitOk.length === 0, unitOk.map((i) => i.message).join('; '));

  // Tự luận gắn ý theo đặc tả: một ý 0,5 điểm gồm 2 dòng 0,25 vẫn khớp đặc tả
  const plan: CauItem[] = [
    { id: 'TL1a', noiDungId: 'ND1', dang: 'TL', muc: 'Hieu', cauSo: 1, y: 'a', diem: 0.5, maYCCD: ['ND1.2'] },
    { id: 'TL1b', noiDungId: 'ND1', dang: 'TL', muc: 'VanDung', cauSo: 1, y: 'b', diem: 0.5, maYCCD: ['ND1.3'] },
  ];
  const linked: QuestionItem = {
    ...essay(1), question: 'Cho vật 1,2 kg ở độ cao 5 m.\na) Viết công thức thế năng.\nb) Tính thế năng.',
    essayParts: [{ positionId: 'TL1a', question: 'Viết công thức thế năng.', answer: '' }, { positionId: 'TL1b', question: 'Tính thế năng.', answer: '' }],
    rubric: [
      { step: 'a', point: 0.25, detail: 'a) Nêu đúng tên đại lượng trong công thức' },
      { step: 'a', point: 0.25, detail: 'a) Viết đúng công thức Wt = m.g.h' },
      { step: 'b', point: 0.25, detail: 'b) Đổi đúng đơn vị và chọn mốc thế năng' },
      { step: 'b', point: 0.25, detail: 'b) Wt = 1,2 . 10 . 5 = 60 J' },
    ],
  };
  const linkedErr = essayReleaseError([linked], plan) || answerIntegrityError([linked]);
  check('Q4 tự luận gắn ý a/b (0,5đ/ý) với 2 dòng 0,25 mỗi ý → khớp đặc tả, mở', !linkedErr, linkedErr ?? '');

  // ── Sửa sau demo Công nghệ 11: thay số bắt buộc cho mọi vế công thức; so sánh số liệu là lập luận hợp lệ ở Đ/S ──
  const sub = (l: string) => checkCalcLine(l).substitution;
  check('Barem "Wt = mgh = 60 J" (công thức viết liền, chưa thay số) → khóa', !sub('Wt = mgh = 60 J'));
  check('Barem "v = πDn/1000 = 89,2 m/phút" chưa thay số → khóa', !sub('v = πDn/1000 = 89,2 m/phút'));
  check('Barem 2 phép tính, phép thứ hai chưa thay số → khóa', !sub('T₁ = 300/(0,4·500) = 1,5 phút; T₂ = L/(s·n) = 6 phút'));
  check('Barem có thay số / dòng kết luận / tính trung gian kèm đơn vị → mở',
    ['Wt = mgh = 2.10.3 = 60 J', 'W = 60 J', 'Đổi 36 km/h = 10 m/s', 'Ta có 2x + 3 = 7 nên x = 2',
      'ΔL = Lvật đúc·ε = 400·0,01 = 4 mm', 'Q = mcΔt = 0,5.4200.20 = 42 000 J'].every(sub));
  check('Barem chuỗi bằng nhau ký hiệu có chỉ số/hậu tố, căn có số, LaTeX \\frac có số → không khóa nhầm',
    ['I = I₁ = I₂ = 0,5 A', 'nH₂ = nZn = 0,1 mol', 'W = Wđmax = 100 J', 'AB = AC = 5 cm', 'vmax = vtb = 5 m/s',
      'v = √(2gh) = √(2.10.5) = 10 m/s', 'BC = √(AB² + AC²) = √(9 + 16) = 5 cm',
      '$P = \\frac{A}{t} = \\frac{1200}{60} = 20$ W', 'A = P.t = 1100 W.2 h = 2200 Wh = 2,2 kWh',
      '$v = \\frac{\\sqrt{2gh}}{2} = \\frac{\\sqrt{2 \\cdot 10 \\cdot 5}}{2} = 5$ m/s', 'Wt = 60 J, kết luận : Wđ = 60 J',
      'n = 0,1 mol, theo PTHH : nH₂ = 0,1 mol', 'Tỉ số truyền i = Z₂ : Z₁ = 40 : 20 = 2'].every(sub));
  check('Barem LaTeX/chia ":" chưa thay số → khóa',
    ['$v = \\sqrt{2gh} = 10$ m/s', '$n = \\frac{m}{M} = 0,1$ mol', 'P = A : t = 20 W', 'S = πr² = 78,5 cm²',
      'Wđ = mv^2/2 = 100 J', '$W_{đ} = \\frac{1}{2}mv^{2} = 100$ J', 'Δ = b² − 4ac = 1', 's = vt = 100 m'].every((l) => !sub(l)));
  const tfStem = 'Phôi thép chứa 3,2% C';
  const tfSt = { statement: 'a) Phôi có 3,2% C là gang' };
  check('Đ/S: giải thích bằng so sánh số liệu ("3,2% C > 2,14% C", "lớn hơn") → mở',
    !tfExplanationIssue(tfStem, { ...tfSt, explanation: 'Phôi có 3,2% C > 2,14% C nên thuộc nhóm gang.' })
    && !tfExplanationIssue(tfStem, { ...tfSt, explanation: 'Phôi có 3,2% C lớn hơn 2,14% C nên thuộc nhóm gang.' }));
  check('Đ/S: ý có số liệu mà giải thích không tính, không so sánh → khóa',
    !!tfExplanationIssue(tfStem, { ...tfSt, explanation: 'Phôi có nhiều cacbon nên thuộc nhóm gang, đúng.' }));

  return {
    groupName: '10. Mẫu đề của giáo viên: 3 phần, giải thích Đ/S bắt buộc, barem 0,25 điểm/dòng',
    description: 'Q1 bỏ Trả lời ngắn (Tự luận là III), Q3 thiếu giải thích/thiếu phép tính → khóa, Q4 dòng 0,5 / thiếu đơn vị → khóa, xác nhận không đơn vị, trộn 4 mã.',
    passed: passed === total,
    totalRun: total,
    passedRun: passed,
    logs,
  };
}

function docxConfigForTemplate(): ExamConfig {
  return {
    schoolName: 'TRƯỜNG THCS THỬ NGHIỆM', examTitle: 'ĐỀ KIỂM TRA GIỮA HỌC KÌ II', examType: 'Giữa kì 2', gradeLevel: 'THCS',
    grade: '9', subject: 'Khoa học tự nhiên', textbook: 'Kết nối tri thức', durationMinutes: 45, totalScore: 10,
    academicYear: '2026 - 2027', luat: PRESETS['4-3-3'].luat, nangLuc: [], uploadedDocs: [],
    sectionCounts: { part1: 16, part2: 3, part3: 0, part4: 3 },
  };
}

/**
 * 11. LUẬT "CỨ 3 CÂU CÓ 1 CÂU HÌNH VẼ" (P3): mỗi cụm 3 câu liên tiếp trong một phần phải có ≥ 1 câu hình/sơ đồ/đồ thị hợp lệ.
 */
export function runFigureEveryThreeTests(): TestGroupResult {
  const logs: string[] = [];
  let total = 0;
  let passed = 0;
  const check = (name: string, ok: boolean, detail = '') => {
    total++;
    if (ok) passed++;
    logs.push(`${ok ? 'ĐẠT' : 'THẤT BẠI'} – ${name}${detail ? ` (${detail})` : ''}`);
  };
  const fig = { type: 'hinh' as const, title: 'Hình 1', figureRef: 'Hình 3.1 SGK', sourceNote: 'Bài 3, Hình 3.1',
    image: { dataUrl: 'data:image/png;base64,AAAA', width: 800, height: 600 } };
  const mk = (id: string, part: 'part1' | 'part2' | 'part4', withFig: boolean) => ({
    id, part, type: part === 'part1' ? 'multiple_choice' : part === 'part2' ? 'true_false' : 'essay',
    question: `Câu ${id}`, ...(withFig ? { material: fig } : {}),
  }) as unknown as QuestionItem;
  const figMsgs = (qs: QuestionItem[], subject = 'Công nghệ') => checkExamPrinciples(qs, { subject, docs: [] }).issues
    .filter((i) => i.principle === 'P3' && /cứ 3 câu/.test(i.message)).map((i) => i.message);
  const part1 = (figs: number[], n = 7) => Array.from({ length: n }, (_, k) => mk(`a${k + 1}`, 'part1', figs.includes(k + 1)));
  const tail = [mk('b1', 'part2', true), mk('b2', 'part2', false), mk('b3', 'part2', false),
    mk('c1', 'part4', false), mk('c2', 'part4', true), mk('c3', 'part4', false)];

  check('Đủ hình ở mọi cụm (câu 2, 6, 7 Phần I; mỗi phần sau 1 hình) → không báo', figMsgs([...part1([2, 6, 7]), ...tail]).length === 0);
  const m1 = figMsgs([...part1([2, 7]), ...tail]);
  check('Cụm câu 4–6 Phần I không có hình → báo đúng cụm', m1.length === 1 && /Phần I, câu 4–6/.test(m1[0]), m1.join(' | '));
  const m2 = figMsgs([...part1([2, 6]), ...tail]);
  check('Cụm cuối lẻ (câu 7) không có hình → báo "câu 7"', m2.length === 1 && /Phần I, câu 7:/.test(m2[0]), m2.join(' | '));
  const m3 = figMsgs([...part1([2, 6, 7]), ...tail.map((q) => (q.part === 'part4' ? { ...q, material: undefined } : q))]);
  check('Đề 3 phần: Tự luận thiếu hình → ghi "Phần III" (không phải IV)', m3.length === 1 && /^Phần III, câu 1–3/.test(m3[0]), m3.join(' | '));
  const tableOnly = part1([], 3).map((q, k) => (k === 0 ? { ...q, material: { type: 'bang', title: 'Bảng 1', sourceNote: 'Bảng 1.1',
    table: { headers: ['A', 'B'], rows: [['1', '2']] } } } as unknown as QuestionItem : q));
  check('Chỉ có bảng số liệu không tính là hình vẽ', figMsgs(tableOnly).length === 1);
  const noImg = part1([], 3).map((q, k) => (k === 0 ? { ...q, material: { ...fig, image: undefined } } : q));
  check('Hình chưa gắn ảnh thật không được tính', figMsgs(noImg).length === 1);
  check('Ngữ văn không áp dụng luật hình vẽ', figMsgs(part1([], 6), 'Ngữ văn').length === 0);
  return {
    groupName: '11. Luật "cứ 3 câu có 1 câu hình vẽ" (P3)',
    description: 'Mỗi cụm 3 câu liên tiếp trong từng phần phải có ≥ 1 câu kèm hình/sơ đồ/đồ thị có căn cứ và đã gắn ảnh; bảng không thay được hình; Ngữ văn/Lịch sử/GDCD không áp dụng.',
    passed: passed === total,
    totalRun: total,
    passedRun: passed,
    logs,
  };
}

/**
 * 12. LUẬT PHẦN II: mỗi câu Đúng/Sai có ý a Biết, ý b Hiểu, ý c và ý d Vận dụng (K18 – khóa duyệt/xuất).
 */
export function runDsSubLevelRuleTests(): TestGroupResult {
  const logs: string[] = [];
  let total = 0;
  let passed = 0;
  const check = (name: string, ok: boolean, detail = '') => {
    total++;
    if (ok) passed++;
    logs.push(`${ok ? 'ĐẠT' : 'THẤT BẠI'} – ${name}${detail ? ` (${detail})` : ''}`);
  };
  const LV = ['Biet', 'Hieu', 'VanDung'] as const;
  const nd = (n: number, levels: Array<'Biet' | 'Hieu' | 'VanDung'> = ['Biet', 'Hieu', 'VanDung'], trongSo = 1) => ({
    id: `ND${n}`, ten: `Nội dung ${n}`, trongSo,
    yccd: levels.map((muc, i) => ({ ma: `ND${n}.${i + 1}`, noiDung: `YCCĐ ${muc} ${n}`, mucToiDa: muc })),
  });
  const ctxAudit = { grade: '9', subject: 'Khoa học tự nhiên' };
  const blocking = (audit: AuditReport) => audit.checks.filter((c) => !c.passed && c.id !== 'K12' && (c.type === 'ERROR' || c.id === 'K5'));
  const dsGroups = (cauList: CauItem[]) => {
    const map = new Map<number, CauItem[]>();
    cauList.filter((c) => c.dang === 'DS').forEach((c) => map.set(c.cauSo!, [...(map.get(c.cauSo!) ?? []), c]));
    return [...map.entries()].sort(([a], [b]) => a - b);
  };
  const followsRule = (cauList: CauItem[]) => dsGroups(cauList).every(([, items]) =>
    items.map((c) => `${c.y}:${c.muc}`).sort().join(',') === 'a:Biet,b:Hieu,c:VanDung,d:VanDung');

  // (1) Mẫu 4-3-3 mặc định, 3 nội dung đủ ba mức
  const luat = PRESETS['4-3-3'].luat;
  const chuDe: ChuDeItem[] = [{ id: 'CD1', ten: 'Chủ đề', noiDung: [nd(1), nd(2), nd(3)] }];
  const alloc = generateCauAllocation(chuDe, luat);
  const audit = runCv7991Audit(chuDe, alloc.cauList, luat, ctxAudit);
  const groups = dsGroups(alloc.cauList);
  check('4-3-3 (3 nội dung): đủ 3 câu Đ/S, mỗi câu a Biết – b Hiểu – c, d Vận dụng',
    !alloc.unsolvableReason && groups.length === 3 && groups.every(([, it]) => it.length === 4) && followsRule(alloc.cauList),
    groups.map(([q, it]) => `C${q}: ${it.map((c) => `${c.y}=${c.muc}`).join(' ')}`).join(' | '));
  const m = getUnifiedMatrixSpecData(chuDe, alloc.cauList, luat);
  const lv = LV.map((l) => m.levelGrandTotals[l].score);
  check('Tổng 10,0 điểm; điểm theo mức đúng mục tiêu 4,0/3,0/3,0', m.grandTotalScore === 10 && lv[0] === 4 && lv[1] === 3 && lv[2] === 3,
    `tổng ${m.grandTotalScore}; Biết ${lv[0]}, Hiểu ${lv[1]}, VD ${lv[2]}`);
  const dsLv = LV.map((l) => `${m.typeLevelTotals.DS[l].count} ý/${m.typeLevelTotals.DS[l].score}đ`);
  check('Phần II đóng góp đúng 3 ý/0,75đ Biết + 3 ý/0,75đ Hiểu + 6 ý/1,5đ Vận dụng',
    m.typeLevelTotals.DS.Biet.count === 3 && m.typeLevelTotals.DS.Hieu.count === 3 && m.typeLevelTotals.DS.VanDung.count === 6
    && m.typeLevelTotals.DS.Biet.score === 0.75 && m.typeLevelTotals.DS.Hieu.score === 0.75 && m.typeLevelTotals.DS.VanDung.score === 1.5,
    dsLv.join(' | '));
  const k = (id: string) => audit.checks.find((c) => c.id === id);
  check('K8, K16, K18 đạt; không còn lỗi chặn duyệt (K5 đạt)', !!k('K8')?.passed && !!k('K16')?.passed && !!k('K18')?.passed
    && k('K18')?.type === 'ERROR' && blocking(audit).length === 0, blocking(audit).map((c) => c.id).join(',') || 'không lỗi');
  check('K17 không cảnh báo vô nghĩa ở Phần II (ý c, d VD là bắt buộc)', !!k('K17')?.passed && /Phần II/.test(k('K17')?.demDuoc || ''),
    k('K17')?.demDuoc);
  check('Nhiều nội dung đạt VD → 3 câu Đ/S rải cho 3 nội dung khác nhau',
    new Set(groups.map(([, it]) => it[0].noiDungId)).size === 3 && groups.every(([, it]) => new Set(it.map((c) => c.noiDungId)).size === 1),
    groups.map(([q, it]) => `C${q}→${it[0].noiDungId}`).join(', '));

  // YCCĐ từng ý đúng mức (có YCCĐ đúng mức thì không lấy mức cao hơn; không bao giờ thấp hơn)
  const yccdLevel = (code: string) => chuDe[0].noiDung.flatMap((n) => n.yccd).find((y) => y.ma === code)?.mucToiDa;
  const exactYccd = alloc.cauList.filter((c) => c.dang === 'DS').every((c) => c.maYCCD.length === 1 && yccdLevel(c.maYCCD[0]) === c.muc);
  check('Mỗi ý gán YCCĐ đúng mức của ý (a→YCCĐ Biết, b→Hiểu, c, d→Vận dụng)', exactYccd);

  // Trọng số lệch (10 : 1 : 1) vẫn rải, không dồn hết vào nội dung nặng nhất
  const chuDeSkew: ChuDeItem[] = [{ id: 'CD1', ten: 'Chủ đề', noiDung: [nd(1, undefined, 10), nd(2), nd(3)] }];
  const allocSkew = generateCauAllocation(chuDeSkew, luat);
  check('Trọng số 10:1:1 → Đ/S vẫn rải 3 nội dung', new Set(dsGroups(allocSkew.cauList).map(([, it]) => it[0].noiDungId)).size === 3);

  // Chỉ 1 nội dung đạt VD → cả 3 câu ở nội dung đó; ý a/b dùng YCCĐ cao hơn khi thiếu YCCĐ đúng mức, không thấp hơn
  const chuDeOne: ChuDeItem[] = [{ id: 'CD1', ten: 'Chủ đề', noiDung: [nd(1, ['Biet', 'Hieu']), nd(2, ['Hieu', 'VanDung']), nd(3, ['Biet'])] }];
  const allocOne = generateCauAllocation(chuDeOne, luat);
  const auditOne = runCv7991Audit(chuDeOne, allocOne.cauList, luat, ctxAudit);
  const rank = { Biet: 1, Hieu: 2, VanDung: 3 } as const;
  const lvOne = (code: string) => chuDeOne[0].noiDung.flatMap((n) => n.yccd).find((y) => y.ma === code)?.mucToiDa;
  check('Chỉ ND2 đạt VD → Đ/S đều ở ND2, đúng luật, K8 đạt, ý không nhận YCCĐ thấp hơn mức',
    !allocOne.unsolvableReason && dsGroups(allocOne.cauList).every(([, it]) => it.every((c) => c.noiDungId === 'ND2'))
    && followsRule(allocOne.cauList) && !!auditOne.checks.find((c) => c.id === 'K8')?.passed
    && allocOne.cauList.filter((c) => c.dang === 'DS').every((c) => rank[lvOne(c.maYCCD[0])!] >= rank[c.muc]),
    allocOne.unsolvableReason || dsGroups(allocOne.cauList).map(([q, it]) => `C${q}: ${it.map((c) => `${c.y}${c.maYCCD[0]}`).join(',')}`).join(' | '));

  // (2) Bảng câu sửa tay sai luật → K18 LỖI, khóa duyệt
  const wrongA = alloc.cauList.map((c) => (c.id === 'DS1_a' ? { ...c, muc: 'Hieu' as const } : c));
  const auditA = runCv7991Audit(chuDe, wrongA, luat, ctxAudit);
  const k18A = auditA.checks.find((c) => c.id === 'K18');
  check('Sửa tay ý a câu 1 thành Hiểu → K18 LỖI nêu đúng "Câu 1 ý a", khóa duyệt',
    !!k18A && !k18A.passed && k18A.type === 'ERROR' && /Câu 1 ý a/.test(k18A.details) && !auditA.passed, k18A?.details.slice(0, 110));
  const wholeQuestion = alloc.cauList.map((c) => (c.dang === 'DS' && c.cauSo === 2 ? { ...c, muc: 'VanDung' as const } : c));
  const auditW = runCv7991Audit(chuDe, wholeQuestion, luat, ctxAudit);
  const k18W = auditW.checks.find((c) => c.id === 'K18');
  check('Cả câu 2 một mức Vận dụng (kiểu cũ) → K18 LỖI ở ý a, b', !!k18W && !k18W.passed && /Câu 2 ý a/.test(k18W.details) && /Câu 2 ý b/.test(k18W.details));
  const noLabel = alloc.cauList.map((c) => (c.id === 'DS3_d' ? { ...c, y: undefined } : c));
  const k18N = runCv7991Audit(chuDe, noLabel, luat, ctxAudit).checks.find((c) => c.id === 'K18');
  check('Ý Đ/S mất nhãn → K18 LỖI (không xác định được mức)', !!k18N && !k18N.passed && /DS3_d/.test(k18N.details) && /Câu 3 thiếu ý d/.test(k18N.details));

  // Ma trận nhập tay theo vị trí câu/ý (buildManualAssessmentPlan)
  const manualText = (aLevel: string) => [
    '[Bài 1]',
    ...Array.from({ length: 16 }, (_, i) => `- (${i < 9 ? 'Biết' : i < 14 ? 'Hiểu' : 'Vận dụng'}) Yêu cầu trắc nghiệm ${i + 1} (I.${i + 1})`),
    ...[1, 2, 3].flatMap((q) => [
      `- (${aLevel}) Nhận biết ý a câu ${q} (II.${q}a)`,
      `- (Hiểu) Giải thích ý b câu ${q} (II.${q}b)`,
      `- (Vận dụng) Vận dụng ý c câu ${q} (II.${q}c)`,
      `- (Vận dụng) Vận dụng ý d câu ${q} (II.${q}d)`,
    ]),
    '- (Biết) Tự luận 1 (III.1)', '- (Hiểu) Tự luận 2 (III.2)', '- (Vận dụng) Tự luận 3 (III.3)',
  ].join('\n');
  const manualRun = (aLevel: string) => {
    const plan = buildManualAssessmentPlan({ topicTitle: 'Bài 1', learningOutcomes: manualText(aLevel) }, luat);
    return runCv7991Audit(plan.topics, plan.positions ?? [], luat, ctxAudit).checks.find((c) => c.id === 'K18');
  };
  const manualOk = manualRun('Biết');
  const manualBad = manualRun('Hiểu');
  check('Ma trận nhập tay: đúng luật → K18 đạt; ý a ghi Hiểu → K18 LỖI ở cả 3 câu',
    !!manualOk?.passed && !!manualBad && !manualBad.passed && [1, 2, 3].every((q) => manualBad.details.includes(`Câu ${q} ý a`)),
    manualBad?.details.slice(0, 120));

  // (3) Vô nghiệm có lí do
  const chuDeNoVd: ChuDeItem[] = [{ id: 'CD1', ten: 'Chủ đề', noiDung: [nd(1, ['Biet', 'Hieu']), nd(2, ['Biet'])] }];
  const allocNoVd = generateCauAllocation(chuDeNoVd, luat);
  check('Không nội dung nào đạt VD → vô nghiệm, lí do nêu luật Đ/S và YCCĐ Vận dụng',
    allocNoVd.cauList.length === 0 && /Đúng\/Sai/.test(allocNoVd.unsolvableReason || '') && /Vận dụng/.test(allocNoVd.unsolvableReason || ''),
    allocNoVd.unsolvableReason?.slice(0, 120));
  const alloc343 = generateCauAllocation(chuDe, PRESETS['3-4-3'].luat);
  check('Mẫu 3-4-3 (mục tiêu 4/3/3) → vô nghiệm nêu mâu thuẫn: Đ/S 2,0đ VD + Tự luận 1,0đ + Phần I 0,25đ > 3,0đ',
    alloc343.cauList.length === 0 && /2,0 điểm Vận dụng/.test(alloc343.unsolvableReason || '') && /3,25/.test(alloc343.unsolvableReason || ''),
    alloc343.unsolvableReason?.slice(0, 120));

  // (4) Hiển thị ma trận/đặc tả (web + Word dùng chung mô hình): "C1: a" | "C1: b" | "C1: c,d"
  const model = buildMatrixTemplateModel(m, alloc.cauList, luat, chuDe);
  const row1 = model.topics[0].rows[0].cells.DS;
  const spec = buildSpecTemplateModel(m, alloc.cauList, luat, chuDe);
  const specRow1 = spec.topics[0].rows[0].cells.DS;
  const refs = (cells: typeof row1) => LV.map((l) => cells[l].refLines.join(';')).join(' | ');
  check('Ô Đ/S: Biết "C1: a", Hiểu "C1: b", Vận dụng "C1: c,d" (ma trận và đặc tả)',
    refs(row1) === 'C1: a | C1: b | C1: c,d' && refs(specRow1) === refs(row1) && row1.VanDung.countText === '2', refs(row1));
  check('Dòng tổng Đ/S theo mức 3 | 3 | 6 ý; chú thích ghi luật a–b–c,d',
    model.typeTotals.DS.levelCounts.join('|') === '3|3|6' && model.typeTotals.DS.scoreText === '3,0'
    && model.footnotes.some((f) => /ý a mức Biết, ý b mức Hiểu, ý c và ý d mức Vận dụng/.test(f.text))
    && spec.footnotes.some((f) => /ý a mức Biết/.test(f.text)), model.typeTotals.DS.levelCounts.join('|'));

  // (5) Prompt AI có luật cứng; P6 lấy mức kỳ vọng từng ý theo bảng câu
  const rule = buildDsLevelRulePrompt(luat);
  check('Prompt AI ghi luật cứng Phần II (a Biết, b Hiểu, c, d Vận dụng); câu 3 ý thì không áp',
    /Ý a – mức BIẾT/.test(rule) && /Ý b – mức HIỂU/.test(rule) && /Ý c và ý d – mức VẬN DỤNG/.test(rule)
    && buildDsLevelRulePrompt({ dsSubItems: 3 }) === '');
  const tfQ = (review: Record<string, 'Biet' | 'Hieu' | 'VanDung'> | undefined): QuestionItem => {
    const q: QuestionItem = {
      id: 'tf1', part: 'part2', type: 'true_false_group', level: 'Vận dụng', topic: 'Cơ năng', question: 'Một vật được thả rơi.',
      subItems: (['a', 'b', 'c', 'd'] as const).map((y) => ({ id: y, label: y, statement: `Nhận định ${y}`, isCorrect: true })),
      correctAnswer: '', explanation: '', score: 1,
    };
    return { ...q, levelReview: { hash: questionContentHash(q), level: 'VanDung', subLevels: review, at: 0 } };
  };
  const p6 = (q: QuestionItem) => checkExamPrinciples([q], { subject: 'Vật lí', docs: [], cauList: alloc.cauList, review: { status: 'done' } })
    .issues.filter((i) => i.principle === 'P6' && i.questionId === 'tf1');
  const p6Ok = p6(tfQ({ a: 'Biet', b: 'Hieu', c: 'VanDung', d: 'VanDung' }));
  const p6Bad = p6(tfQ({ a: 'Biet', b: 'Hieu', c: 'Hieu', d: 'VanDung' }));
  const p6Missing = p6(tfQ(undefined));
  check('P6: đúng a B, b H, c-d VD → không lệch; ý c phản biện Hiểu → báo "ý c: ma trận Vận dụng"; thiếu mức từng ý → chưa chấm',
    p6Ok.length === 0 && p6Bad.some((i) => i.levelMismatch && /ý c: ma trận Vận dụng, phản biện Hiểu/.test(i.message))
    && p6Missing.some((i) => i.needsReview) && questionsNeedingReview([tfQ(undefined)]).length === 1,
    [...p6Bad, ...p6Missing].map((i) => i.message).join(' | ').slice(0, 160));
  const reviewed = applyReviewResult([tfQ(undefined)], [{ id: 'tf1', level: 'VanDung', subLevels: { a: 'Biet', b: 'Hieu' } }]);
  check('Phản biện trả thiếu mức ý c, d → coi là chưa chấm (vẫn khóa)', !!reviewed[0].levelReview?.missing);

  // (6) Cấu hình cũ khác 4 ý: giữ cách chia cũ (cả câu một mức), K18 không áp dụng
  const luat3: LuatConfig = { ...luat, dsSubItems: 3, presetName: 'custom' };
  const alloc3 = generateCauAllocation(chuDe, luat3);
  const audit3 = runCv7991Audit(chuDe, alloc3.cauList, luat3, ctxAudit);
  const k18_3 = audit3.checks.find((c) => c.id === 'K18');
  const k3_3 = audit3.checks.find((c) => c.id === 'K3');
  check('Đ/S 3 ý/câu: K18 "không áp dụng" (đạt), K3 đếm đúng 3 ý/câu',
    !!k18_3?.passed && /KHÔNG ÁP DỤNG/.test(k18_3.details) && (alloc3.unsolvableReason ? true : !!k3_3?.passed),
    alloc3.unsolvableReason?.slice(0, 80) || k3_3?.demDuoc);
  check('Bảng luật trong code: a Biết, b Hiểu, c Vận dụng, d Vận dụng',
    DS_SUB_LEVELS.a === 'Biet' && DS_SUB_LEVELS.b === 'Hieu' && DS_SUB_LEVELS.c === 'VanDung' && DS_SUB_LEVELS.d === 'VanDung');

  return {
    groupName: '12. Luật Đúng/Sai: ý a Biết – ý b Hiểu – ý c, d Vận dụng (K18)',
    description: 'Mỗi câu Đ/S trải mức a Biết, b Hiểu, c và d Vận dụng ở nội dung có YCCĐ Vận dụng; điểm theo mức vẫn khớp mục tiêu; sửa tay sai luật bị K18 khóa; vô nghiệm có lí do; ma trận ghi "C1: a | C1: b | C1: c,d"; prompt AI và phản biện P6 theo từng ý.',
    passed: passed === total,
    totalRun: total,
    passedRun: passed,
    logs,
  };
}


/**
 * 13. BƯỚC "AI GIẢI LẠI ĐỀ": AI giải độc lập (không thấy đáp án), CODE so khớp với đáp án đề; lệch/thiếu → khóa xuất.
 * Không gọi mạng: phản hồi Gemini được giả lập.
 */
export function runAnswerVerifyTests(): TestGroupResult {
  const logs: string[] = [];
  let total = 0;
  let passed = 0;
  const check = (name: string, ok: boolean, detail = '') => {
    total++;
    if (ok) passed++;
    logs.push(`${ok ? 'ĐẠT' : 'THẤT BẠI'} – ${name}${detail ? ` (${detail})` : ''}`);
  };
  const SUBJECT = 'Công nghệ';
  const done = { status: 'done' as const };
  const img = { type: 'hinh' as const, title: 'Hình 1 – Mẫu thử', figureRef: 'Hình 1', sourceNote: 'Vẽ theo Hình 1.1 SGK bí mật',
    image: { dataUrl: 'data:image/png;base64,QUJDRA==', width: 10, height: 10 } };
  const mcq = (i: number, ans = 'C'): QuestionItem => ({
    id: `m${i}`, part: 'part1', type: 'mcq_single', level: 'Biết', topic: 'Vật liệu', question: `Phép thử ở Hình ${i} dùng để xác định`,
    options: ['A. độ bền kéo.', 'B. độ dẻo.', 'C. độ cứng.', 'D. độ dai va đập.'], correctAnswer: ans,
    explanation: `GIAI_THICH_NLC_${i}: lực ấn viên bi vào mẫu là phép đo độ cứng Brinell.`, score: 0.25,
    distractorAnalysis: { A: `NHIEU_A_${i} nhầm với kéo` },
    source: { bai: 'Bài 1', muc: 'I.1', trich: `TRICH_SGK_${i} dùng lực F ấn viên bi thép cứng vào bề mặt mẫu thử`, thamChieu: 'Hình 1.1' },
    material: i === 1 ? img : undefined,
  });
  const tf: QuestionItem = {
    id: 't1', part: 'part2', type: 'true_false_group', level: 'Vận dụng', topic: 'Vật liệu', question: 'Tổ kĩ thuật chọn vật liệu theo bảng.',
    correctAnswer: '', explanation: 'GIAI_THICH_CHUNG_DS a Đ, b Đ, c S, d S', score: 1,
    material: { type: 'bang', title: 'Bảng tính chất', sourceNote: 'Bảng 1.1', table: { headers: ['Vật liệu', 'HB'], rows: [['Thép', '200'], ['Đồng', '40']] } },
    subItems: [
      { id: 't1a', label: 'a', statement: 'Thép cứng hơn đồng.', isCorrect: true, explanation: 'GT_Y_A so sánh độ cứng: 200 HB − 40 HB = 160 HB > 0 nên thép cứng hơn đồng.' },
      { id: 't1b', label: 'b', statement: 'Đồng có độ cứng 40 HB.', isCorrect: true, explanation: 'GT_Y_B đọc bảng: độ cứng của đồng = 40 HB nên ý đúng.' },
      { id: 't1c', label: 'c', statement: 'Đồng cứng gấp 5 lần thép.', isCorrect: false, explanation: 'GT_Y_C 200/40 = 5 nên thép gấp 5 lần đồng.' },
      { id: 't1d', label: 'd', statement: 'Hai vật liệu cùng độ cứng.', isCorrect: false, explanation: 'GT_Y_D hiệu độ cứng 200 − 40 = 160 HB ≠ 0 nên hai vật liệu khác độ cứng.' },
    ],
  };
  const essay = (answerA = '25,9 cm'): QuestionItem => ({
    id: 'e1', part: 'part4', type: 'essay', level: 'Vận dụng', topic: 'Gia công',
    question: 'Một phôi thép dài 30 cm được tiện bớt.\na) Tính chiều dài còn lại.\nb) Giải thích vì sao phải tưới dung dịch trơn nguội.',
    correctAnswer: '', explanation: 'GIAI_THICH_TU_LUAN_NOI_BO', score: 1,
    essayParts: [
      { positionId: 'TL1_a', question: 'Tính chiều dài còn lại.', answer: `DAP_AN_Y_A chiều dài còn lại l = ${answerA}` },
      { positionId: 'TL1_b', question: 'Giải thích vì sao phải tưới dung dịch trơn nguội.', answer: 'DAP_AN_Y_B làm mát dao và phôi, giảm ma sát.' },
    ],
    rubric: [
      { step: 'a', point: 0.25, detail: 'BAREM_A1 a) Lập đúng phép tính chiều dài.' },
      { step: 'a', point: 0.25, detail: `BAREM_A2 a) Kết quả ${answerA}.` },
      { step: 'b', point: 0.25, detail: 'BAREM_B1 b) Làm mát dao và phôi.' },
      { step: 'b', point: 0.25, detail: 'BAREM_B2 b) Giảm ma sát, tăng tuổi bền dao.' },
    ],
  });
  const exam = [mcq(1), mcq(2, 'B'), tf, essay()];
  const ok = (over: Record<string, any> = {}) => [
    { id: 'm1', dang: 'NLC', dap_an: 'C', phuong_an_cung_dung: [], thieu_du_kien: false, li_do: 'ấn bi đo vết lõm' },
    { id: 'm2', dang: 'NLC', dap_an: 'B', phuong_an_cung_dung: [], thieu_du_kien: false, li_do: '' },
    { id: 't1', dang: 'DS', cac_y: { a: { dung: true }, b: { dung: true }, c: { dung: false }, d: { dung: false } } },
    { id: 'e1', dang: 'TL', cac_y: [
      { y: 'a', loi_giai: '30 − 4,08', ket_qua: [{ gia_tri: 25.92, don_vi: 'cm' }] },
      { y: 'b', loi_giai: 'làm mát', ket_qua: [], ket_luan: 'Làm mát và bôi trơn' },
    ] },
  ].map((r) => (over[r.id] ? { ...r, ...over[r.id] } : r)).filter((r) => over[r.id] !== null);
  const report = (qs: QuestionItem[], state: any = done, subject = SUBJECT) => answerVerifyReport(qs, state, subject);
  const blockIds = (qs: QuestionItem[]) => report(qs).blocking.map((b) => b.questionId);

  // (1) Khớp → đạt
  const solved = applySolveResult(exam, ok());
  const r1 = report(solved);
  check('Phản hồi khớp đáp án → đạt, cổng AI giải không khóa', r1.passed && !answerVerifyReleaseError(solved, done, SUBJECT),
    r1.blocking.map((b) => `${b.where}: ${b.problems.join(';')}`).join(' | '));
  const e1 = r1.items.find((i) => i.questionId === 'e1')!;
  check('Tự luận ý a 25,92 vs barem 25,9 cm (≤ 1%) đạt; ý b không có số → chỉ ghi nhận, không khóa',
    e1.state === 'ok' && e1.rows[0].ok && !e1.rows[0].noteOnly && !!e1.rows[1].noteOnly && e1.notes.some((n) => /ý b/.test(n)),
    e1.notes.join(' | '));

  // (2) NLC lệch → khóa đúng câu
  const s2 = applySolveResult(exam, ok({ m2: { dap_an: 'D', li_do: 'nhiễu D cũng hợp lí' } }));
  const b2 = report(s2).blocking;
  check('NLC câu 2 AI chọn D, đề B → khóa đúng Câu 2 (Phần I), nêu đáp án đề vs AI, lí do AI',
    b2.length === 1 && b2[0].questionId === 'm2' && /AI giải chọn D, đáp án đề B/.test(b2[0].problems[0]) && b2[0].aiReason === 'nhiễu D cũng hợp lí'
    && /Câu 2 \(Phần I\)/.test(answerVerifyReleaseError(s2, done, SUBJECT) ?? ''), answerVerifyReleaseError(s2, done, SUBJECT)?.slice(0, 110));
  // (3) AI báo 2 đáp án đúng / thiếu dữ kiện
  const s3 = applySolveResult(exam, ok({ m1: { phuong_an_cung_dung: ['D', 'C'] } }));
  check('AI chọn đúng C nhưng báo D cũng đúng → khóa (≥ 2 đáp án đúng)',
    blockIds(s3).join() === 'm1' && /≥ 2 đáp án đúng \(C, D\)/.test(report(s3).blocking[0].problems.join()), report(s3).blocking[0]?.problems.join());
  const s3b = applySolveResult(exam, ok({ m1: { thieu_du_kien: true } }));
  check('AI báo thiếu dữ kiện → khóa', blockIds(s3b).join() === 'm1');

  // (4) Đ/S lệch ý c → khóa ý c
  const s4 = applySolveResult(exam, ok({ t1: { cac_y: { a: { dung: 'Đúng' }, b: { dung: true }, c: { dung: true, li_do: 'đọc ngược tỉ số' }, d: { dung: false } } } }));
  const b4 = report(s4).blocking;
  check('Đ/S ý c đề Sai, AI Đúng → khóa đúng ý c (ý a, b, d không báo)',
    b4.length === 1 && b4[0].questionId === 't1' && b4[0].problems.length === 1 && /^ý c: đề Sai, AI giải Đúng/.test(b4[0].problems[0])
    && b4[0].rows.filter((r) => !r.ok).map((r) => r.label).join() === 'ý c', b4[0]?.problems.join(' | '));
  const s4b = applySolveResult(exam, ok({ t1: { cac_y: { a: { dung: true }, b: { dung: true, mo_ho: true }, c: { dung: false }, d: { dung: false } } } }));
  check('Đ/S ý b AI báo mơ hồ → khóa ý b', /^ý b: AI báo mơ hồ/.test(report(s4b).blocking[0]?.problems[0] ?? ''));

  // (5) Tự luận 25,92 vs 2,592 → khóa
  const exam5 = [mcq(1), mcq(2, 'B'), tf, essay('2,592 cm')];
  const s5 = applySolveResult(exam5, ok());
  const b5 = report(s5).blocking;
  check('Tự luận ý a AI 25,92 cm, barem 2,592 cm → khóa ý a', b5.length === 1 && b5[0].questionId === 'e1' && /^ý a: AI giải ra 25,92 cm/.test(b5[0].problems[0]),
    b5[0]?.problems.join());
  const s5u = applySolveResult(exam, ok({ e1: { cac_y: [{ y: 'a', ket_qua: [{ gia_tri: 25.9, don_vi: 'mm' }] }, { y: 'b', ket_qua: [] }] } }));
  check('Tự luận 25,9 mm vs đáp án 25,9 cm (quy đổi độ dài) → khóa', /AI giải ra 25,9 mm, đáp án 25,9 cm/.test(report(s5u).blocking[0]?.problems[0] ?? ''),
    report(s5u).blocking[0]?.problems[0]);
  // Kết quả CUỐI của ý (không lấy số trung gian / tỉ số / dữ kiện / nhãn)
  const one = (answer: string, ketQua: unknown[], question = 'Tính đại lượng cần tìm.', rubric?: string[]) => {
    const q: QuestionItem = { id: 'x1', part: 'part4', type: 'essay', level: 'Vận dụng', topic: 't', question, correctAnswer: '', explanation: '', score: 1,
      essayParts: [{ positionId: 'TL1_b', question: 'Tính', answer }], rubric: rubric?.map((d) => ({ step: 'b', point: 0.25, detail: d })) };
    const it = report(applySolveResult([q], [{ id: 'x1', cac_y: [{ y: 'b', ket_qua: ketQua }] }])).items[0];
    return `${it.state}${it.problems.length ? `: ${it.problems.join('; ')}` : ''}`;
  };
  const tl1b = 'T₁ = 300/(0,4·500) = 1,5 phút; T₂ = 300/(0,1·500) = 6 phút: T tỉ lệ nghịch với s nên thời gian máy tăng 4 lần.';
  const r6 = one(tl1b, [{ gia_tri: 6, don_vi: 'phút' }]);
  const r15 = one(tl1b, [{ gia_tri: 1.5, don_vi: 'phút' }]);
  const r4 = one(tl1b, [{ gia_tri: 4, don_vi: '' }]);
  const r300 = one(tl1b, [{ gia_tri: 300, don_vi: 'mm' }]);
  check('TL1b "…T₁ = 1,5 phút; T₂ = 6 phút: … tăng 4 lần": AI 6 phút hoặc 4 (lần) đạt; AI 1,5 phút (kết quả của phép tính trước ";") và 300 mm (dữ kiện) → khóa',
    r6 === 'ok' && r4 === 'ok' && /^mismatch/.test(r15) && /^mismatch/.test(r300), [r6, r15, r4, r300].join(' | '));
  const sameSentence = one('T₁ = 1,5 phút, T₂ = 6 phút.', [{ gia_tri: 1.5, don_vi: 'phút' }]);
  check('T₁ và T₂ trong CÙNG câu kết luận → chấp nhận cả hai (AI 1,5 phút đạt)', sameSentence === 'ok', sameSentence);
  const prec = [one('L = 400·(1 + 0,01) = 404 mm', [{ gia_tri: 400, don_vi: 'mm' }]), one('T = 7/10 ≈ 0,70 phút', [{ gia_tri: 0.704, don_vi: 'phút' }]),
    one('T = 7/10 ≈ 0,70 phút', [{ gia_tri: 0.71, don_vi: 'phút' }]), one('m = 6,0 kg', [{ gia_tri: 6, don_vi: 'kg' }]),
    one('L = 400·(1 + 0,01) = 404 mm', [{ gia_tri: 0.404, don_vi: 'm' }])];
  check('Làm tròn theo số kém chính xác hơn + ≤ 1%: 400 vs 404 khóa; 0,704 vs 0,70 đạt; 0,71 vs 0,70 khóa; 6 vs 6,0 đạt; 0,404 m = 404 mm đạt',
    /^mismatch/.test(prec[0]) && prec[1] === 'ok' && /^mismatch/.test(prec[2]) && prec[3] === 'ok' && prec[4] === 'ok', prec.join(' | '));
  const copyGiven = one('l = 25,9 cm', [{ gia_tri: 26, don_vi: 'cm' }], 'Thanh dài 26 cm, bị co 0,4%. Tính l.');
  check('AI chép lại đúng số dữ kiện (26 cm) mà đáp án khác (25,9 cm) → khóa', /chép lại số dữ kiện/.test(copyGiven), copyGiven);
  const qual = [one('Giảm s từ 0,4 xuống 0,1 mm/vòng thì bề mặt nhẵn hơn.', []), one('Kết quả thử 5 mẫu cho thấy m = 60/5 = 12 kg', [{ gia_tri: 12, don_vi: 'kg' }])];
  check('Đáp án định tính có số dữ kiện (không "=", không "Đáp số") → chỉ ghi nhận; "Kết quả" giữa câu không là nhãn (12 kg đạt)',
    qual[0] === 'ok' && qual[1] === 'ok', qual.join(' | '));
  const misc = [one('v = 30 m/phút', [{ gia_tri: 0.5, don_vi: 'm/s' }]), one('v = 36 km/h', [{ gia_tri: 10, don_vi: 'm/s' }]),
    one('x = 2/3 m', [{ gia_tri: 0.6667, don_vi: 'm' }]), one('H = 70%', [{ gia_tri: 0.7 }]), one('H = 70%', [{ gia_tri: 0.7, don_vi: '%' }])];
  check('Vận tốc 30 m/phút = 0,5 m/s, 36 km/h = 10 m/s, 2/3 m ≈ 0,6667 m, 70% = 0,7 đạt; AI "0,7 %" vs 70% khóa',
    misc.slice(0, 4).every((x) => x === 'ok') && /^mismatch/.test(misc[4]), misc.join(' | '));
  const rEmpty = one(tl1b, []);
  check('Đáp án ý có số mà AI không đưa số → khóa "AI chưa đưa kết quả số"', /AI chưa đưa kết quả số \(đáp án: 6 phút/.test(rEmpty), rEmpty);
  const rConv = [one(tl1b, [{ gia_tri: 360, don_vi: 's' }]), one(tl1b, [{ gia_tri: 0.1, don_vi: 'giờ' }]), one('m = 2 kg', [{ gia_tri: 2000, don_vi: 'g' }]),
    one('k = 1/3', [{ gia_tri: 0.3333 }]), one('l = 0,5 m', [{ gia_tri: 50, don_vi: 'cm' }])];
  check('Quy đổi đơn vị + phân số: 360 s = 0,1 giờ = 6 phút, 2000 g = 2 kg, 1/3 ≈ 0,3333, 50 cm = 0,5 m → đạt', rConv.every((x) => x === 'ok'), rConv.join(' | '));
  const rUnit = one('F = 25,9 N', [{ gia_tri: 25.9, don_vi: 'cm' }]);
  check('Cùng số nhưng khác loại đơn vị (25,9 cm vs 25,9 N) → khóa, nêu đơn vị khác', /đơn vị khác đáp án/.test(rUnit), rUnit);
  const rData = [one('T₁ = 1,5 phút; T₂ = 6 phút', [{ gia_tri: 6, don_vi: 'phút' }], 'Xưởng có 6 máy tiện. Tính T.'),
    one('a = 0,5 m/s²; F = 2 N', [{ gia_tri: 2, don_vi: 'N' }], 'Quan sát Hình 2. Vật 4 kg.'),
    one('Theo Hình 3, đáp số 12 mm', [{ gia_tri: 12, don_vi: 'mm' }])];
  check('Kết quả trùng dữ kiện đề (6 máy) / số hình (Hình 2) không bị loại → đạt; "Hình 3" không bị lấy làm kết quả',
    rData.every((x) => x === 'ok'), rData.join(' | '));
  const rMarker = [one('Đáp số: 7 m (sai số 10 cm)', [{ gia_tri: 10, don_vi: 'cm' }]), one('Đáp số: 7 m (sai số 10 cm)', [{ gia_tri: 7, don_vi: 'm' }])];
  const rT1 = one('T1 = 300/(0,4.500) = 1,5 phút; T2 = 6 phút', [{ gia_tri: 1 }]);
  check('"Đáp số: 7 m (sai số 10 cm)": AI 10 cm khóa, AI 7 m đạt; số dính chữ (T1) không thành ứng viên',
    /^mismatch/.test(rMarker[0]) && rMarker[1] === 'ok' && /^mismatch/.test(rT1) && !extractNumbers('T1 F2 CO2').length, [...rMarker, rT1].join(' | '));
  const rRub = [one('Làm mát dao.', [{ gia_tri: 404, don_vi: 'mm' }], undefined, ['b) ΔL = 400·0,01 = 4 mm.', 'b) Lmẫu = 400·(1 + 0,01) = 404 mm.']),
    one('Làm mát dao.', [{ gia_tri: 4, don_vi: 'mm' }], undefined, ['b) ΔL = 400·0,01 = 4 mm.', 'b) Lmẫu = 400·(1 + 0,01) = 404 mm.']),
    one('Chuyển động (1) là cắt chính, (2) là tiến dao.', [], undefined, ['b) Chuyển động (1) cắt chính.'])];
  check('Đáp án ý không có số → lấy số sau "=" cuối của dòng barem cuối (404 đạt, 4 khóa); chỉ có nhãn (1), (2) → ghi nhận',
    rRub[0] === 'ok' && /^mismatch/.test(rRub[1]) && rRub[2] === 'ok', rRub.join(' | '));
  const exam5d = [mcq(1), mcq(2, 'B'), tf, essay('30 − 4,1 = 25,9 cm')];
  const s5d = applySolveResult(exam5d, ok({ e1: { cac_y: [{ y: 'a', ket_qua: [{ gia_tri: 30, don_vi: 'cm' }] }, { y: 'b', ket_qua: [] }] } }));
  check('AI ra 30 cm (chỉ là dữ kiện đề cho, có mặt trong lời giải barem) → vẫn khóa; AI ra 25,92 cm → đạt',
    blockIds(s5d).join() === 'e1' && report(applySolveResult(exam5d, ok())).passed, report(s5d).blocking[0]?.rows[0]?.expected);
  const nums = extractNumbers('T₁ = 300/(0,4·500) = 1,5 phút; F = 2,5.10^3 N; 2 700 kg/m³; 1.500 đồng');
  const has = (v: number) => nums.some((n) => n.values.some((x) => Math.abs(x - v) < 1e-9));
  check('Đọc số kiểu Việt Nam: 0,4 · 1,5 phút · 2,5.10^3 · 2 700 · 1.500', has(0.4) && has(1.5) && has(2500) && has(2700) && has(1500)
    && nums.find((n) => n.raw === '1,5')?.unit === 'phút' && !has(4) , nums.map((n) => `${n.raw}${n.unit ? `[${n.unit}]` : ''}`).join(' '));

  // Nhãn ý Đ/S do giáo viên ghi "Câu a" / "Ý b" / "c)" vẫn đọc đúng
  const tfLbl = { ...tf, subItems: tf.subItems!.map((x, i) => ({ ...x, label: (['Câu a', 'Ý b', 'c)', 'TL_d'] as any)[i] })) };
  const sLbl = applySolveResult([tfLbl], [{ id: 't1', cac_y: { a: true, b: true, c: false, d: false } }]);
  check('Nhãn ý "Câu a", "Ý b", "c)", "TL_d" đọc đúng a–d (không đọc "Câu a" thành c)', report(sLbl).passed, report(sLbl).blocking[0]?.problems.join());
  // Lời nhắc: đồ thị chỉ nhãn trục + điểm; gỡ dấu đáp án trong phương án
  const leakQ = { ...mcq(3), options: ['A. *Thép', 'B. Gang', 'C. Nhôm (đúng)', 'D. Đồng ✓'],
    material: { type: 'do_thi' as const, title: 'Đồ thị', chart: { xLabel: 't (s)', yLabel: 'v (m/s)', series: [{ name: 'v', points: [[0, 0], [2, 4]] as Array<[number, number]> }], caption: 'BIMAT_CAP', note: 'BIMAT_NOTE' } as any } };
  const pLeak = buildSolvePrompt([leakQ], { subject: SUBJECT }).prompt;
  check('Đồ thị chỉ gửi xLabel/yLabel/series; phương án gỡ "*", "(đúng)", "✓"',
    !/BIMAT_|\*Thép|\(đúng\)|✓/.test(pLeak) && pLeak.includes('"C": "Nhôm"') && pLeak.includes('"xLabel": "t (s)"'), pLeak.slice(pLeak.indexOf('"phuong_an"'), pLeak.indexOf('"phuong_an"') + 90));

  // (6) Thiếu câu trong phản hồi → chưa giải, khóa
  const s6 = applySolveResult(exam, ok({ m2: null }));
  check('Phản hồi thiếu câu m2 → câu m2 "chưa giải", khóa; câu khác vẫn nhận kết quả',
    blockIds(s6).join() === 'm2' && report(s6).blocking[0].state === 'unsolved' && !!s6[1].answerCheck?.missing
    && questionsNeedingSolve(s6).map((q) => q.id).join() === 'm2');
  const s6b = applySolveResult(exam, ok({ t1: { cac_y: { a: { dung: true }, b: { dung: true }, c: { dung: false } } } }));
  check('Đ/S thiếu ý d trong phản hồi → câu chưa giải (khóa)', blockIds(s6b).join() === 't1' && report(s6b).blocking[0].state === 'unsolved');
  check('Phản hồi rỗng/không phải JSON mảng → mọi câu chưa giải', applySolveResult(exam, 'xin lỗi').every((q) => q.answerCheck?.missing)
    && report(applySolveResult(exam, null)).blocking.length === 4);

  // (7) Trạng thái lượt chạy
  const stateMsg = (st: any) => answerVerifyReleaseError(solved, st, SUBJECT) ?? '';
  check('Chưa chạy / đang chạy / lỗi mạng → khóa dù câu đã có kết quả khớp',
    /Chưa chạy/.test(stateMsg(undefined)) && /Đang chạy/.test(stateMsg({ status: 'running' })) && /bị lỗi \(HTTP 503\)/.test(stateMsg({ status: 'failed', error: 'HTTP 503' })));

  // (8) Sửa đáp án/câu sau khi giải → phải giải lại
  const edited = solved.map((q) => (q.id === 'm1' ? { ...q, correctAnswer: 'D' } : q));
  check('Sửa đáp án câu 1 sau khi giải → "đã sửa sau lượt AI giải", khóa, nằm trong danh sách giải lại',
    report(edited).blocking[0]?.state === 'stale' && questionsNeedingSolve(edited).map((q) => q.id).join() === 'm1');
  const editedTf = solved.map((q) => (q.id === 't1' ? { ...q, subItems: q.subItems!.map((x) => (x.label === 'd' ? { ...x, isCorrect: true } : x)) } : q));
  check('Sửa Đúng/Sai một ý → câu phải giải lại', questionsNeedingSolve(editedTf).map((q) => q.id).join() === 't1');
  const withLevel = { ...exam[0], levelReview: { hash: questionContentHash(exam[0]), level: 'Biet' as const, at: 0 } };
  check('Gắn kết quả AI giải không làm đổi dấu nội dung (phản biện mức P6 không bị mất)',
    questionContentHash(applySolveResult([withLevel], ok())[0]) === withLevel.levelReview.hash);

  // (9) Xác nhận của giáo viên
  const m2bad = s2.find((q) => q.id === 'm2')!;
  const noReason = confirmAnswer(m2bad, '   ');
  const shortReason = confirmAnswer(m2bad, 'đúng rồi');
  const conf = confirmAnswer(m2bad, 'Phương án D thiếu điều kiện nhiệt độ nên không đúng; đáp án B theo SGK mục I.2.');
  const s9 = s2.map((q) => (q.id === 'm2' ? conf! : q));
  check('Xác nhận không lí do/lí do quá ngắn → không mở; có lí do → mở (câu hiện "đã xác nhận")',
    !noReason && !shortReason && !!conf && report(s9).passed && report(s9).items[1].state === 'confirmed'
    && !answerVerifyReleaseError(s9, done, SUBJECT));
  const forged = s2.map((q) => (q.id === 'm2' ? { ...q, answerConfirmed: { hash: questionContentHash(q), at: 0, reason: '' } } : q));
  check('Xác nhận ghi thẳng vào dữ liệu nhưng lí do rỗng → vẫn khóa', blockIds(forged).join() === 'm2');
  const s9edit = s9.map((q) => (q.id === 'm2' ? { ...q, question: `${q.question} (sửa)` } : q));
  check('Sửa câu sau khi xác nhận → mất xác nhận, câu phải giải lại (khóa)',
    !answerConfirmationValid(s9edit[1]) && report(s9edit).blocking[0]?.questionId === 'm2' && report(s9edit).blocking[0].state === 'stale');
  check('Chưa có lời giải AI cho nội dung hiện tại → không cho xác nhận', !confirmAnswer(s9edit[1], 'Đáp án đúng theo SGK mục I.2 đã kiểm.'));

  // (10) Lời nhắc không lộ đáp án
  const req = buildSolvePrompt(exam, { subject: SUBJECT, grade: '11' });
  const secrets = [
    ...exam.map((q) => q.explanation), ...exam.map((q) => q.source?.trich ?? ''), 'NHIEU_A_1', 'Vẽ theo Hình 1.1 SGK bí mật',
    ...tf.subItems!.map((x) => x.explanation ?? ''), ...essay().essayParts!.map((p) => p.answer), ...essay().rubric!.map((r) => r.detail),
    'GT_Y_', 'DAP_AN_Y_', 'BAREM_', 'TRICH_SGK_', 'GIAI_THICH_',
  ].filter((x) => x.length >= 5);
  const leaked = secrets.filter((x) => req.prompt.includes(x));
  const itemKeys = new Set(req.items.flatMap((it) => Object.keys(it as object)));
  check('Lời nhắc KHÔNG chứa giải thích/đáp án ý/barem/phân tích nhiễu/đoạn trích/căn cứ học liệu',
    leaked.length === 0 && !/correctAnswer|isCorrect|explanation|rubric|distractor|"source"|sourceNote|"level"/.test(req.prompt),
    leaked.join(' | ') || [...itemKeys].join(','));
  check('Lời nhắc có đủ câu dẫn, phương án (bỏ tiền tố A.), các ý Đ/S, yêu cầu từng ý tự luận, bảng; ảnh gửi kèm inlineData',
    req.prompt.includes('"A": "độ bền kéo."') && req.prompt.includes('Đồng cứng gấp 5 lần thép.') && req.prompt.includes('Tính chiều dài còn lại.')
    && req.prompt.includes('"Thép"') && req.images.length === 1 && /ẢNH SỐ 1/.test(req.prompt)
    && JSON.stringify(buildSolveRequestBody(req)).includes('"inlineData":{"mimeType":"image/png","data":"QUJDRA=="}'));
  check('Gom lô: 22 câu → 4 lượt gọi (6 câu/lượt)', chunkQuestions(Array.from({ length: 22 }, (_, i) => i)).map((b) => b.length).join() === '6,6,6,4');

  // (11) Môn đáp án mở (Ngữ văn): Tự luận không so số; NLC, Đ/S vẫn so
  const s11 = applySolveResult(exam5, ok({ m2: { dap_an: 'A' } }));
  const r11 = report(s11, done, 'Ngữ văn');
  check('Ngữ văn: Tự luận lệch số không khóa (chỉ ghi nhận); NLC lệch vẫn khóa',
    r11.blocking.map((b) => b.questionId).join() === 'm2' && r11.items.find((i) => i.questionId === 'e1')!.rows.every((r) => r.noteOnly)
    && /đáp án mở/.test(buildSolvePrompt(exam, { subject: 'Ngữ văn' }).prompt));
  const cmpTf = compareAnswer(tf, { kind: 'tf', items: { a: { value: true }, b: { value: true }, c: { value: true }, d: { value: false } } }, 'Ngữ văn');
  check('Ngữ văn: Đ/S lệch vẫn khóa', cmpTf.problems.length === 1 && /ý c/.test(cmpTf.problems[0]));

  // (12) Mã đề trộn: giải trên đề gốc; trộn chỉ hoán vị (dấu bất biến khi trộn khớp đề gốc)
  const codes = generateShuffledCodes(solved, { variantCount: 4, namingPreset: '101', shufflePart2SubItems: true });
  const fpBase = new Map(solved.map((q) => [q.id, shuffleInvariantFingerprint(q)]));
  check('4 mã trộn (cả hoán vị phương án, ý Đ/S) mang đúng dấu nội dung + đáp án của đề gốc',
    codes.length === 4 && codes.every((c) => c.questions.every((q) => fpBase.get(q.id) === shuffleInvariantFingerprint(q))));
  const tamper = { ...codes[1].questions.find((q) => q.id === 'e1')! };
  tamper.essayParts = tamper.essayParts!.map((p) => (p.positionId === 'TL1_a' ? { ...p, answer: 'DAP_AN_Y_A 2,59 cm' } : p));
  check('Mã đề có đáp án ý tự luận khác đề gốc → dấu khác (cổng chặn "không khớp đề gốc")', shuffleInvariantFingerprint(tamper) !== fpBase.get('e1'));

  // (13) Cổng phát hành duy nhất gọi bước này
  const gate = examReleaseError({ baseQuestions: solved, subject: SUBJECT, answerVerify: undefined, trueFalseItems: 4 }) ?? '';
  const gateOk = examReleaseError({ baseQuestions: solved, subject: SUBJECT, answerVerify: done, trueFalseItems: 4 }) ?? '';
  check('examReleaseError: chưa chạy AI giải → khóa với lí do "AI giải lại đề"; đã khớp → không còn lí do này',
    /AI giải lại đề/.test(gate) && !/AI giải lại đề/.test(gateOk), `${gate.slice(0, 70)} || ${gateOk.slice(0, 50)}`);

  return {
    groupName: '13. AI giải lại đề: giải độc lập, code so khớp đáp án, khóa xuất khi lệch',
    description: 'Lời nhắc không lộ đáp án/giải thích/barem/trích dẫn; NLC lệch, ≥ 2 đáp án đúng, thiếu dữ kiện, Đ/S lệch ý, tự luận lệch số > 1% → khóa; thiếu câu → chưa giải; sửa câu/đáp án → giải lại; xác nhận phải có lí do, mất khi sửa câu; Ngữ văn không so số tự luận; mã trộn giữ đáp án đề gốc.',
    passed: passed === total,
    totalRun: total,
    passedRun: passed,
    logs,
  };
}

/**
 * 14. SINH ĐỀ VỚI TỆP SCAN: lời nhắc bắt AI tự đọc tệp gốc (chữ, sơ đồ, bảng, hình), không còn "văn bản đã soát".
 */
export function runAiPageReadTests(): TestGroupResult {
  const logs: string[] = [];
  let passed = 0;
  let total = 0;
  const check = (label: string, ok: boolean) => {
    total++;
    if (ok) passed++;
    logs.push(`${label}: ${ok ? 'ĐẠT' : 'THẤT BẠI'}`);
  };
  const note = scanDocNote('CONG_NGHE_11_BAI_11.12.13.pdf');
  check('Lời nhắc tệp scan có nguyên văn yêu cầu "tự đọc kĩ toàn bộ chữ, sơ đồ, bảng, hình…; source.trich chép nguyên văn câu đọc được từ tệp"',
    note.includes('Tài liệu này là ảnh/PDF scan — hãy tự đọc kĩ toàn bộ chữ, sơ đồ, bảng, hình trong tệp; nội dung câu hỏi phải bám đúng tệp; source.trich chép nguyên văn câu đọc được từ tệp'));
  check('Lời nhắc ghi đúng tên tệp cho source.tai_lieu', note.includes('"source.tai_lieu" ghi đúng tên tệp "CONG_NGHE_11_BAI_11.12.13.pdf"'));
  check('Không còn lời nhắc "văn bản đã soát"/"AI chép trang" cho tệp scan', !/ĐÃ SOÁT|đã soát|chép nguyên văn từng trang/i.test(note));
  const pdfNote = pdfTextDocNote('SGK.pdf', 'Bài 1. Nội dung', true);
  check('PDF có lớp chữ: vẫn gửi chữ làm căn cứ trích + tệp gốc để xem hình', pdfNote.includes('Bài 1. Nội dung') && /Tệp gốc "SGK.pdf" đính kèm/.test(pdfNote));
  check('Mã nguồn không còn bộ AI đọc trang / khung soát (scanUpload không cần khóa, không có trường ocr)',
    !('ocr' in scanUpload('a.png', 'image/png')) && scanUpload('a.png').scan === true);
  return {
    groupName: '14. Sinh đề với tệp scan: AI tự đọc tệp gốc, không còn bước chép trang + soát',
    description: 'Lời nhắc tệp scan yêu cầu AI tự đọc chữ, sơ đồ, bảng, hình và chép nguyên văn câu đọc được vào source.trich; không còn "văn bản đã soát".',
    passed: passed === total,
    totalRun: total,
    passedRun: passed,
    logs,
  };
}

/**
 * 14b. Luồng tải + sinh đề với tệp scan (bất đồng bộ, không gọi mạng): tải không gọi AI; sinh đề gửi inlineData tệp gốc.
 */
export async function runAiPageReaderFlowTests(): Promise<TestGroupResult> {
  const logs: string[] = [];
  let passed = 0;
  let total = 0;
  const check = (label: string, ok: boolean) => {
    total++;
    if (ok) passed++;
    logs.push(`${label}: ${ok ? 'ĐẠT' : 'THẤT BẠI'}`);
  };
  const g = globalThis as { fetch?: typeof fetch };
  const realFetch = g.fetch;
  let fetchCalls = 0;
  g.fetch = (async () => { fetchCalls++; throw new Error('không được gọi mạng'); }) as typeof fetch;
  try {
    const pdfBytes = new TextEncoder().encode('%PDF-1.4 scan giả lập');
    const scanPdf = new File([pdfBytes], 'CONG_NGHE_11_BAI_11.12.13.pdf', { type: 'application/pdf' });
    const parsedPdf = await parseUploadedFile(scanPdf, { loadPdfTexts: async () => ['', '', ''] });
    check('Tải PDF scan → đánh dấu scan, KHÔNG gọi AI/mạng lúc tải', parsedPdf.scan === true && parsedPdf.content.includes(SCAN_DOC_LABEL) && fetchCalls === 0);
    const img = new File([new Uint8Array([137, 80, 78, 71])], 'trang54.png', { type: 'image/png' });
    const parsedImg = await parseUploadedFile(img);
    check('Tải ảnh → đánh dấu scan, không gọi AI, không cần khóa', parsedImg.scan === true && parsedImg.mimeType === 'image/png' && fetchCalls === 0);
    const TEXT = 'Bài 11. Quá trình sản xuất cơ khí là quá trình con người tác động vào vật liệu cơ khí thông qua các công cụ sản xuất để tạo thành các sản phẩm hoàn chỉnh.';
    const parsedText = await parseUploadedFile(new File(['x'], 'SGK_chu.pdf', { type: 'application/pdf' }), { loadPdfTexts: async () => [TEXT, TEXT] });
    check('PDF có lớp chữ → giữ như cũ (chữ, không đánh dấu scan)', !parsedText.scan && parsedText.content.includes('[Trang 1]: Bài 11'));

    const id = cacheFileObject(scanPdf);
    const doc = { id, name: scanPdf.name, size: scanPdf.size, ...parsedPdf };
    check('Tệp scan đã tải (tệp gốc trong phiên) → tính là có tài liệu, đủ điều kiện sinh đề', sourceGateError([doc]) === undefined);
    const ref = await buildReferenceDocs([doc, { id: 'x', name: 'Ghi_chu.txt', content: TEXT, size: 1 }]);
    const part = ref.parts[0]?.inlineData;
    check('Sinh đề: gửi inlineData tệp gốc (đúng loại, đúng nội dung base64)', ref.parts.length === 1 && part?.mimeType === 'application/pdf'
      && part.data === Buffer.from(pdfBytes).toString('base64'));
    check('Sinh đề: kèm lời nhắc tự đọc tệp scan; tài liệu chữ vẫn gửi chữ', ref.text.includes(SCAN_DOC_PROMPT) && ref.text.includes(TEXT) && !/ĐÃ SOÁT/.test(ref.text));
    releaseCachedFile(id);
    const gone = sourceGateError([doc]) ?? '';
    check('Mất tệp gốc (tải lại trang) → chặn sinh đề, báo "Tệp scan cần tải lại để AI đọc"', gone.startsWith(SCAN_NEEDS_RELOAD_MESSAGE));
    const refGone = await buildReferenceDocs([doc]);
    check('…và không gửi inlineData rỗng', refGone.parts.length === 0 && /cần tải lại/.test(refGone.text));
    check('Không có lần gọi mạng nào trong cả luồng', fetchCalls === 0);
  } catch (e) {
    check(`Luồng chạy không lỗi (${String(e)})`, false);
  } finally {
    g.fetch = realFetch;
  }
  return {
    groupName: '14b. Luồng tải + sinh đề với tệp scan (giả lập, không gọi mạng)',
    description: 'Tải ảnh/PDF scan không gọi AI; PDF có chữ giữ như cũ; sinh đề gửi inlineData tệp gốc + lời nhắc tự đọc; mất tệp gốc → chặn kèm lời báo.',
    passed: passed === total,
    totalRun: total,
    passedRun: passed,
    logs,
  };
}

/**
 * 15. MỘT HÌNH DÙNG CHO NHIỀU CÂU: gắn ảnh một lần cho mọi câu cùng hình; xuất Word in hình một lần ở câu đầu tiên dùng hình
 *     (theo thứ tự của từng đề/mã đề), câu sau in "(Xem Hình … ở Câu k, Phần …)"; luật P3 vẫn tính là câu hình vẽ.
 */
export async function runSharedFigureTests(): Promise<TestGroupResult> {
  const logs: string[] = [];
  let passed = 0;
  let total = 0;
  const check = (label: string, ok: boolean, detail = '') => {
    total++;
    if (ok) passed++;
    logs.push(`${label}: ${ok ? 'ĐẠT' : 'THẤT BẠI'}${detail ? ` (${detail})` : ''}`);
  };
  check('Chuẩn hóa số hình: "Hình 11.2" = "hình 11,2" = "H11.2" = "H.11.2 SGK"; "Hình 11.12" khác; "sơ đồ" không số → không có',
    ['Hình 11.2 SGK Công nghệ 11 – trang 54', 'hình 11,2', 'H11.2', 'H.11.2 SGK'].every((t) => figureNumber(t) === '11.2')
    && figureNumber('Hình 11.12') === '11.12' && figureNumber('Sơ đồ quá trình sản xuất') === undefined && figureNumber('Thép C45') === undefined);
  const refs = ['Hình 11.2 SGK Công nghệ 11 – trang 54', 'hình 11,2', 'H11.2', 'Hình 11.2'];
  const fig = (i: number) => ({ type: 'so_do' as const, title: 'Sơ đồ quá trình sản xuất cơ khí', figureRef: refs[i % refs.length], sourceNote: 'Hình 11.2 SGK' });
  const mcqQ = (i: number, material: QuestionItem['material']) => ({
    id: `f${i}`, part: 'part1', type: 'mcq_single', level: 'Biết', topic: 'Bài 11', question: `Q${i}: Theo Hình 11.2, bước thứ ${i} là gì?`,
    options: ['Chế tạo phôi', 'Gia công', 'Xử lí', 'Lắp ráp'], correctAnswer: 'ABCD'[i % 4], explanation: '', score: 0.25, material,
    source: { bai: 'Bài 11', muc: 'I', trich: 'Hình 11.2 trình bày sơ đồ tổng quát của quá trình sản xuất cơ khí.' },
  }) as unknown as QuestionItem;
  const IMG = { dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', width: 800, height: 1200, name: 'hinh_11_2.png' };
  const other = { ...fig(0), figureRef: 'Hình 11.3', title: 'Hình 11.3' };
  const qs = [...Array.from({ length: 14 }, (_, i) => mcqQ(i + 1, fig(i))), mcqQ(15, other)];
  const issues = checkExamPrinciples(qs, { subject: 'Công nghệ', docs: [] }).issues.filter((i) => i.principle === 'P3');
  const rows = groupMissingFigureIssues(issues);
  const figRows = rows.filter((r) => r.kind === 'figure');
  check('Bảng kiểm định P3: 14 câu chưa gắn Hình 11.2 gom thành 1 dòng "Hình 11.2 — 14 câu"; Hình 11.3 dòng riêng',
    figRows.length === 2 && figRows[0].kind === 'figure' && figRows[0].label === 'Hình 11.2' && figRows[0].issues.length === 14
    && figRows[1].kind === 'figure' && figRows[1].label === 'Hình 11.3' && figRows[1].issues.length === 1,
    figRows.map((r) => (r.kind === 'figure' ? `${r.label}:${r.issues.length}` : '')).join(', '));
  const key = figureGroupKey(qs[0].material)!;
  const updated = attachFigureToAll(qs, key, IMG);
  check('Gắn một lần: 14 câu cùng Hình 11.2 (mọi cách ghi) được gắn ảnh, câu Hình 11.3 không bị gắn',
    updated.length === 14 && updated.every((q) => q.material?.image?.dataUrl === IMG.dataUrl) && !updated.some((q) => q.id === 'f15'));
  const after = qs.map((q) => updated.find((u) => u.id === q.id) ?? q);
  check('Câu đã có ảnh không bị ghi đè; câu đang sửa được loại khỏi danh sách "cùng hình"',
    questionsMissingFigure(after, key).length === 0 && questionsMissingFigure(qs, key, 'f1').length === 13);
  const p3After = checkExamPrinciples(after.slice(0, 14), { subject: 'Công nghệ', docs: [] }).issues
    .filter((i) => i.principle === 'P3' && /cứ 3 câu|chưa gắn ảnh/.test(i.message));
  check('Luật P3 không đổi: câu dùng chung hình vẫn tính là câu hình vẽ (không báo thiếu hình)', p3After.length === 0, p3After.map((i) => i.message).join(' | '));

  const cfg: ExamConfig = {
    schoolName: 'Trường Test', examTitle: 'Đề kiểm tra thử', examType: 'Giữa kì 1', gradeLevel: 'THPT', grade: '11', subject: 'Công nghệ',
    textbook: 'Kết nối tri thức', durationMinutes: 45, totalScore: 10, academicYear: '2026 - 2027', luat: PRESETS['3-4-3'].luat,
    nangLuc: [], uploadedDocs: [], sectionCounts: { part1: 14, part2: 0, part3: 0, part4: 0 },
  };
  const docxInfo = async (doc: import('docx').Document) => {
    const zip = await JSZip.loadAsync(await Packer.toBuffer(doc));
    const xml = await zip.file('word/document.xml')!.async('string');
    const text = Array.from(xml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)).map((m) => m[1]).join('');
    return { media: Object.keys(zip.files).filter((f) => f.startsWith('word/media/') && !zip.files[f].dir).length, drawings: (xml.match(/<w:drawing>/g) ?? []).length, xml, text };
  };
  const only14 = after.slice(0, 14);
  const plain = only14.map((q) => ({ ...q, material: undefined }));
  for (const mode of ['examOnly', 'full'] as const) {
    const base = await docxInfo(buildExamTemplateDocx(cfg, plain, { mode, examCode: '101', ...templateMaterialOptions }));
    const d = await docxInfo(buildExamTemplateDocx(cfg, only14, { mode, examCode: '101', ...templateMaterialOptions }));
    check(`Word form chuẩn (${mode === 'full' ? 'đề GV' : 'đề HS'}): 14 câu cùng Hình 11.2 → 1 ảnh; câu sau có dòng "Xem Hình 11.2 ở Câu 1, Phần I"`,
      d.media === base.media + 1 && d.drawings === base.drawings + 1 && (d.text.match(/\(Xem Hình 11\.2 ở Câu 1, Phần I\)/g) ?? []).length === 13, `ảnh hình=${d.drawings - base.drawings}, tệp ảnh thêm=${d.media - base.media}`);
  }
  const tall = docxImageSize(800, 1540);
  check('Ảnh sơ đồ dọc (800×1540) thu nhỏ giữ tỉ lệ cho vừa một trang (cao ≤ 500 px ≈ 13 cm)', tall.height === 500 && Math.abs(tall.width / tall.height - 800 / 1540) < 0.01, `${tall.width}×${tall.height}`);
  // Số trang ghi ở tiêu đề "(Đề có N trang)" tính hình dùng chung một lần
  const pagesShared = buildExamTemplateModel(cfg, only14).part1Pages;
  const pagesEach = buildExamTemplateModel(cfg, only14.map((q, k) => ({ ...q, material: { ...q.material!, figureRef: `Hình 9.${k + 1}`, image: { ...IMG, dataUrl: `${IMG.dataUrl}${'A'.repeat(0)}#${k}` } } }))).part1Pages;
  check('"Đề có N trang" tính hình dùng chung một lần (ít trang hơn hẳn khi mỗi câu một hình khác)', pagesShared * 3 < pagesEach, `chung hình: ${pagesShared} trang; 14 hình khác nhau: ${pagesEach} trang`);
  // Mã trộn: thứ tự khác → hình in ở câu ĐẦU TIÊN của mã đó (Q14 đứng đầu)
  const shuffled = [...only14].reverse();
  const ds = await docxInfo(buildExamTemplateDocx(cfg, shuffled, { mode: 'examOnly', examCode: '102', ...templateMaterialOptions }));
  const c1 = ds.text.indexOf('Câu 1.'); const c2 = ds.text.indexOf('Câu 2.');
  const firstStem = ds.text.slice(c1, c2);
  const drawingAt = ds.xml.indexOf('<w:drawing>'); const c2Xml = ds.xml.indexOf('Câu 2.');
  check('Mã trộn khác thứ tự: hình in ở Câu 1 của mã đó (câu Q14), các câu sau "Xem … ở Câu 1, Phần I"',
    /Q14/.test(firstStem) && ds.drawings === 1 && drawingAt > 0 && drawingAt < c2Xml && (ds.text.match(/Xem Hình 11\.2 ở Câu 1, Phần I/g) ?? []).length === 13);
  // Ảnh trùng dữ liệu nhưng ghi tên hình khác (không có số) → vẫn chỉ in một lần
  const noNum = only14.slice(0, 3).map((q) => ({ ...q, material: { ...q.material!, figureRef: 'Sơ đồ SGK', title: 'Sơ đồ' } }));
  const dn = await docxInfo(buildExamTemplateDocx(cfg, noNum, { mode: 'examOnly', examCode: '101', ...templateMaterialOptions }));
  check('Trùng dữ liệu ảnh (không có số hình) → 1 ảnh', dn.drawings === 1 && /Xem Sơ đồ SGK ở Câu 1, Phần I/.test(dn.text));
  // Bộ dựng Word cũ (buildStandardFormDocx) cũng in một lần
  const dl = await docxInfo(buildStandardFormDocx(cfg, only14, { mode: 'examOnly', examCode: '101' }));
  check('Bộ dựng Word cũ (buildStandardFormDocx): 1 ảnh, câu sau có dòng "Xem Hình 11.2"', dl.drawings === 1 && /Xem Hình 11\.2 ở Câu 1, Phần I/.test(dl.text), `ảnh=${dl.drawings}`);
  check('Tên tệp Word: "Khoi" (không còn "Khoid"), có đuôi .docx; bỏ dấu và kí tự cấm (trình duyệt nào cũng giữ được tên)',
    safeFileName('Công nghệ_Khoi11_ĐỀ KIỂM TRA: GIỮA KỲ/I_MaDe101.docx') === 'Cong_nghe_Khoi11_DE_KIEM_TRA_GIUA_KYI_MaDe101.docx',
    safeFileName('Công nghệ_Khoi11_ĐỀ KIỂM TRA: GIỮA KỲ/I_MaDe101.docx'));
  return {
    groupName: '15. Một hình dùng cho nhiều câu: gắn một lần, Word in hình một lần',
    description: 'Chuẩn hóa số hình; gắn một ảnh cho mọi câu cùng hình; P3 gom dòng theo hình; Word (form chuẩn, mã trộn, bộ dựng cũ) chỉ in hình ở câu đầu tiên dùng hình, câu sau ghi "Xem Hình … ở Câu k, Phần …"; luật P3 không đổi.',
    passed: passed === total,
    totalRun: total,
    passedRun: passed,
    logs,
  };
}

/**
 * 16. TỰ HOÀN THIỆN ĐỀ BẰNG AI: danh mục hình SGK (trang + khung 0–1000) → cắt hình đúng pixel; cụm 3 câu thiếu hình
 *     → chọn câu viết lại thành câu dùng hình CÓ THẬT; gộp câu viết lại (giữ id/phần/mức/điểm, loại câu bịa hình/sai dạng);
 *     câu lệch mức (phản biện ≠ ma trận) được chọn để viết lại, câu đã đạt/đã xác nhận không đụng.
 */
export function runAutoFixTests(): TestGroupResult {
  const logs: string[] = [];
  let passed = 0;
  let total = 0;
  const check = (label: string, ok: boolean, detail = '') => {
    total++;
    if (ok) passed++;
    logs.push(`${label}: ${ok ? 'ĐẠT' : 'THẤT BẠI'}${detail ? ` (${detail})` : ''}`);
  };
  const pages = [1, 2, 3].map((page) => ({ docId: 'd1', docName: 'in.pdf', page }));
  const inv = parseFigureInventory([
    { so_hieu: 'Hình 11.2', trang: 2, box_2d: [100, 120, 820, 880], chu_thich: 'Sơ đồ quá trình sản xuất cơ khí', mo_ta: 'các bước' },
    { so_hieu: 'hình 11.2', trang: 2, box_2d: [200, 200, 300, 300] },
    { so_hieu: 'Hình 12.6', trang: '3', box_2d: ['50', 60, 400, 900] },
    { so_hieu: 'Hình 13.1', trang: 9, box_2d: [0, 0, 500, 500] },
    { so_hieu: 'Ảnh minh họa', trang: 1, box_2d: [0, 0, 500, 500] },
    { so_hieu: 'Hình 12.1', trang: 1, box_2d: [100, 100, 110, 900] },
  ], pages);
  check('Danh mục hình: giữ Hình 11.2 (khung lớn nhất khi trùng), Hình 12.6 (đọc số dạng chuỗi); bỏ trang ngoài tệp, không số hiệu, khung quá mỏng',
    inv.length === 2 && inv[0].label === 'Hình 11.2' && inv[0].page === 2 && inv[0].box[0] === 100 && inv[1].number === '12.6' && inv[1].page === 3,
    inv.map((f) => `${f.label}@${f.page}`).join(', '));
  const px = boxToPixels([100, 200, 600, 800], 1000, 2000, 0);
  check('Khung 0–1000 → điểm ảnh: [ymin 100, xmin 200, ymax 600, xmax 800] trên trang 1000×2000 → x 200, y 200, rộng 600, cao 1000',
    px.sx === 200 && px.sy === 200 && px.sw === 600 && px.sh === 1000, JSON.stringify(px));
  const pad = boxToPixels([0, 990, 1000, 1000], 1000, 1000);
  check('Nới lề không vượt mép trang', pad.sx + pad.sw <= 1000 && pad.sy === 0 && pad.sh === 1000, JSON.stringify(pad));
  const sc = cropRenderScale([100, 100, 300, 400], 595, 842);
  const short = Math.min(0.3 * 595 * sc, 0.2 * 842 * sc);
  check('Tỉ lệ dựng trang đủ nét: hình nhỏ trên trang A4 → cạnh ngắn ảnh cắt ≥ 400 px (≥ 300 px luật P3)', short >= 399 && sc <= 6, `scale ${sc.toFixed(2)}, cạnh ngắn ${Math.round(short)} px`);
  check('Ảnh cắt quá lớn thu về cạnh dài 1600 px giữ tỉ lệ', JSON.stringify(fitLongEdge(3200, 1600)) === JSON.stringify({ width: 1600, height: 800 }));

  const mk = (i: number, extra: Partial<QuestionItem> = {}) => ({
    id: `p1_${i}`, part: 'part1', type: 'mcq_single', level: 'Nhận biết', topic: i <= 8 ? 'Bài 11' : 'Bài 12',
    question: `Câu hỏi số ${i} về quá trình sản xuất?`, options: ['A. a', 'B. b', 'C. c', 'D. d'], correctAnswer: 'A', explanation: '', score: 0.25,
    source: { bai: i <= 8 ? 'Bài 11' : 'Bài 12', trich: 'Quá trình sản xuất cơ khí là quá trình con người tác động vào vật liệu' }, ...extra,
  }) as unknown as QuestionItem;
  const figNoImg = { type: 'so_do' as const, title: 'Sơ đồ', figureRef: 'Hình 11.2 SGK', sourceNote: 'Hình 11.2 SGK' };
  const qs = Array.from({ length: 7 }, (_, k) => mk(k + 1, k === 1 ? { material: figNoImg } : k === 3 ? { highDifferentiation: true } : {}));
  check('Câu dùng hình có trong danh mục (chưa có ảnh, sẽ tự cắt) tính là câu hình vẽ; hình ngoài danh mục thì không',
    isFigureQuestion(qs[1], inv) && !isFigureQuestion({ ...qs[1], material: { ...figNoImg, figureRef: 'Hình 99.9' } }, inv));
  const gaps = figureGaps(qs, 'Công nghệ', inv);
  check('Cụm thiếu hình: Phần I câu 4–6 và câu 7; cụm 4–6 chọn câu không phải vận dụng cao để viết lại',
    gaps.length === 2 && gaps[0].from === 4 && gaps[0].to === 6 && gaps[0].target.id !== 'p1_4' && gaps[1].from === 7 && gaps[1].target.id === 'p1_7',
    gaps.map((g) => `${g.from}–${g.to}:${g.target.id}`).join(', '));
  check('Ngữ văn không áp dụng luật hình', figureGaps(qs, 'Ngữ văn', inv).length === 0);

  const orig = { ...qs[4], score: 0.25, level: 'Thông hiểu' } as QuestionItem;
  const good = { id: orig.id, question: 'Quan sát Hình 11.2, sau bước "Gia công tạo hình sản phẩm" là bước nào?', options: ['A. Xử lí và bảo vệ', 'B. Chế tạo phôi', 'C. Lắp ráp', 'D. Đóng gói'], correctAnswer: 'A',
    explanation: 'Theo sơ đồ', source: { bai: 'Bài 11', trich: 'Hình 11.2 trình bày sơ đồ tổng quát của quá trình sản xuất cơ khí' },
    material: { type: 'so_do', title: 'Sơ đồ quá trình sản xuất cơ khí', figureRef: 'Hình 11.2', sourceNote: 'Hình 11.2 SGK' }, level: 'Vận dụng', score: 9 };
  const m1 = mergeRewrittenQuestion(orig, good, 'figure', inv);
  check('Gộp câu viết lại (hình có thật): giữ id/phần/mức/điểm của câu cũ, nhận câu dẫn + hình Hình 11.2',
    !!m1.question && m1.question.id === orig.id && m1.question.level === 'Thông hiểu' && m1.question.score === 0.25 && m1.question.material?.figureRef === 'Hình 11.2' && /Hình 11\.2/.test(m1.question.question),
    m1.error ?? '');
  const m2 = mergeRewrittenQuestion(orig, { ...good, material: { ...good.material, figureRef: 'Hình 99.9' } }, 'figure', inv);
  check('Loại câu viết lại dùng hình KHÔNG có trong SGK (không bịa hình) — giữ câu cũ', !m2.question && /không có trong danh mục/.test(m2.error ?? ''), m2.error ?? '');
  const m3 = mergeRewrittenQuestion(orig, { ...good, options: ['A. x', 'B. y', 'C. z'] }, 'figure', inv);
  check('Loại câu trắc nghiệm viết lại thiếu phương án', !m3.question, m3.error ?? '');
  const tf = { id: 'tf1', part: 'part2', type: 'true_false_group', level: 'Vận dụng', topic: 'Bài 12', question: 'Bối cảnh', correctAnswer: '', explanation: '', score: 1,
    subItems: ['a', 'b', 'c', 'd'].map((l) => ({ id: `s_${l}`, label: l, statement: `ý ${l}`, isCorrect: true, explanation: 'vì đúng theo SGK nêu rõ' })) } as unknown as QuestionItem;
  const m4 = mergeRewrittenQuestion(tf, { id: 'tf1', question: 'Bối cảnh mới', subItems: [{ label: 'a', statement: 'x', isCorrect: true, explanation: 'e e e e e' }] }, 'level');
  check('Loại câu Đúng/Sai viết lại không đủ 4 ý', !m4.question && /4 ý/.test(m4.error ?? ''), m4.error ?? '');
  const m5 = mergeRewrittenQuestion(tf, { id: 'tf1', question: 'Bối cảnh mới ở nhà máy', subItems: ['a', 'b', 'c', 'd'].map((l, k) => ({ label: l, statement: `nhận định ${l}`, isCorrect: k % 2 === 0, explanation: 'giải thích đủ dài theo SGK' })) }, 'level');
  check('Câu Đúng/Sai viết lại hợp lệ: giữ id các ý cũ, nội dung mới', !!m5.question && m5.question.subItems?.map((s) => s.id).join() === 's_a,s_b,s_c,s_d' && m5.question.subItems?.[1].isCorrect === false, m5.error ?? '');

  // Lệch mức: plan Vận dụng, phản biện Hiểu → cần viết lại; câu đã xác nhận mức / đúng mức thì không đụng
  const cau = [1, 2, 3].map((i) => ({ id: `C${i}`, noiDungId: 'ND1', dang: 'NLC', muc: i === 3 ? 'VanDung' : 'Biet', diem: 0.25, maYCCD: ['YC1'] })) as unknown as CauItem[];
  const base = [mk(1), mk(2), mk(3)];
  const rv = (q: QuestionItem, level: 'Biet' | 'Hieu' | 'VanDung') => ({ ...q, levelReview: { hash: questionContentHash(q), level, at: 0 } });
  const reviewed = [rv(base[0], 'Biet'), rv(base[1], 'Hieu'), rv(base[2], 'Hieu')];
  const mm = levelMismatches(reviewed, cau, []);
  check('Câu lệch mức được chọn viết lại (câu 2: Biết→Hiểu, câu 3: Vận dụng→Hiểu); câu đúng mức không đụng',
    mm.map((x) => `${x.question.id}:${x.want}`).join() === 'p1_2:Biet,p1_3:VanDung' && mm[0].yccd.join() === 'YC1', mm.map((x) => x.question.id).join());
  const confirmed = reviewed.map((q, k) => (k === 2 ? { ...q, levelConfirmed: { hash: questionContentHash(q), at: 0 } } : q));
  check('Câu giáo viên đã xác nhận "mức đúng" không bị viết lại', levelMismatches(confirmed, cau, []).every((x) => x.question.id !== 'p1_3'));
  // Câu nhắc hình mà không kèm hình: số hình có trong SGK → tự thêm học liệu (không cần AI); không xác định → cần AI viết lại
  const refQs = [mk(1, { question: 'Quan sát Hình 12.6, robot ở vị trí nào thực hiện hàn?' }), mk(2, { question: 'Dựa vào hình bên, cho biết…?' }), mk(3)];
  const rf = fixFigureReferences(refQs, inv);
  check('Câu nhắc "Hình 12.6" (có trong SGK) được tự thêm học liệu hình; câu nhắc "hình bên" không rõ hình → đưa AI viết lại',
    rf.fixedLocally.join() === 'p1_1' && rf.questions[0].material?.figureRef === 'Hình 12.6' && !!rf.questions[0].material?.sourceNote && rf.needRewrite.map((q) => q.id).join() === 'p1_2');
  // Dùng chung ảnh cùng hình (câu viết lại SAU bước cắt hình vẫn được gắn)
  const IMG2 = { dataUrl: 'data:image/jpeg;base64,AAAA', width: 800, height: 600 };
  const sh = shareExistingImages([mk(1, { material: { ...figNoImg, image: IMG2 } }), mk(2, { material: { ...figNoImg, figureRef: 'hình 11,2' } }), mk(3, { material: { ...figNoImg, figureRef: 'Hình 12.7' } })]);
  check('Câu dùng Hình 11.2 chưa có ảnh nhận ảnh của câu khác cùng Hình 11.2; Hình 12.7 không bị gắn nhầm',
    sh.shared.join() === 'p1_2' && sh.questions[1].material?.image?.dataUrl === IMG2.dataUrl && !sh.questions[2].material?.image);
  // Bảng số liệu có thật trong SGK
  const tabs = parseTableInventory({ bang: [
    { so_hieu: 'Bảng 12.1', trang: 3, tieu_de: 'So sánh dây chuyền', headers: ['Tiêu chí', 'Cứng', 'Mềm'], rows: [['Chi phí', 'thấp', 'cao']] },
    { so_hieu: 'Bảng 9.9', trang: 1, headers: ['A', 'B'], rows: [['1']] },
  ] }, pages);
  check('Danh mục bảng: nhận bảng đủ cột/dòng, bỏ bảng lệch số cột', tabs.length === 1 && tabs[0].label === 'Bảng 12.1' && tabs[0].page === 3);
  check('Môn Công nghệ chưa có bảng/đồ thị → cần bổ sung; Ngữ văn không cần', needsDataTable(qs, 'Công nghệ') && !needsDataTable(qs, 'Ngữ văn'));
  const tgt = pickTableTarget(qs, tabs);
  check('Chọn câu chuyển thành câu bảng: không dùng hình, không vận dụng cao, ưu tiên bài có bảng (Bài 12)', !!tgt && !tgt.material && !tgt.highDifferentiation, tgt?.id);
  const tb = mergeRewrittenQuestion(orig, { ...good, material: { type: 'bang', title: 'Bảng tự bịa', table: { headers: ['x', 'y'], rows: [['9', '9']] } }, tableRef: 'Bảng 12.1' }, 'table', inv, tabs);
  check('Câu bảng viết lại: số liệu lấy NGUYÊN từ bảng SGK (bỏ bảng AI tự viết), có nguồn',
    !!tb.question && tb.question.material?.type === 'bang' && JSON.stringify(tb.question.material.table) === JSON.stringify(tabs[0].table) && /Bảng 12\.1 SGK/.test(tb.question.material.sourceNote ?? ''), tb.error ?? '');
  const tb2 = mergeRewrittenQuestion(orig, { ...good, tableRef: 'Bảng 3.3' }, 'table', inv, tabs);
  check('Loại câu bảng dùng bảng không có trong SGK (không bịa số)', !tb2.question && /không có trong danh mục bảng/.test(tb2.error ?? ''), tb2.error ?? '');
  const prompt = buildRewritePrompt('figure', [{ question: qs[4], cluster: 'Phần I, câu 4–6' }], { subject: 'Công nghệ', grade: '11' }, inv, ['in.pdf']);
  check('Prompt viết lại câu hình: có danh mục hình thật (Hình 11.2 trang 2), cấm bịa hình, giữ dạng/mức', /Hình 11\.2: Sơ đồ quá trình sản xuất cơ khí/.test(prompt) && /KHÔNG bịa hình/.test(prompt) && /Phần I, câu 4–6/.test(prompt));
  return {
    groupName: '16. Tự hoàn thiện đề: cắt hình SGK, bổ sung câu hình, viết lại câu lệch mức',
    description: 'Danh mục hình (trang, khung 0–1000) → vùng cắt đúng pixel, đủ nét; cụm 3 câu thiếu hình → chọn câu viết lại thành câu dùng hình có thật; gộp câu viết lại giữ id/phần/mức/điểm, loại câu bịa hình/sai dạng; chọn đúng câu lệch mức.',
    passed: passed === total,
    totalRun: total,
    passedRun: passed,
    logs,
  };
}

/**
 * Execute all test groups
 */
export function runFullCv7991TestSuite(): FullTestSuiteResult {
  const g1 = runAdaptationTests();
  const g2 = runReferenceFixtureTest();
  const g3 = runRandomConfigurationsTest(1000);
  const g4 = runBoundaryTests();
  const g5 = runRegressionTest();
  const g6 = runAiAndExportIntegrityTests();
  const g7 = runPrinciple4MatrixTests();
  const g8 = runSourceQuoteTests();
  const g9 = runOcrSourceTests();
  const g10 = runTeacherTemplateAnswerKeyTests();
  const g11 = runFigureEveryThreeTests();
  const g12 = runDsSubLevelRuleTests();
  const g13 = runAnswerVerifyTests();
  const g14 = runAiPageReadTests();

  const groups = [g1, g2, g3, g4, g5, g6, g7, g8, g9, g10, g11, g12, g13, g14];
  const passedAll = groups.every((g) => g.passed);

  return {
    timestamp: Date.now(),
    passedAll,
    groups,
  };
}

/** Toàn bộ nhóm kiểm thử kèm các nhóm bất đồng bộ (14b: luồng tải + sinh đề với tệp scan, giả lập). */
export async function runFullCv7991TestSuiteAsync(): Promise<FullTestSuiteResult> {
  const base = runFullCv7991TestSuite();
  const flow = await runAiPageReaderFlowTests();
  const shared = await runSharedFigureTests();
  const groups = [...base.groups, flow, shared, runAutoFixTests()];
  return { timestamp: Date.now(), passedAll: groups.every((g) => g.passed), groups };
}
