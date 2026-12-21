import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";

export const SAMPLE_DOC_NAME = "展具借用管理办法（示例）.docx";

const SAMPLE_SECTIONS: { heading: string; paragraphs: string[] }[] = [
  {
    heading: "一、适用范围与申请时限",
    paragraphs: [
      "本办法适用于公司各部门开展培训、宣讲和外部展会时的展具借用活动。",
      "借用展具须至少提前两个工作日提交线上申请，并填写活动名称与预计人数。",
      "紧急补展申请是唯一允许当日提交的例外情形，须经部门负责人书面确认。",
      "展架与演示屏幕的领用优先级以活动开始时间先后为依据，先到先得。",
    ],
  },
  {
    heading: "二、借用期限与续借要求",
    paragraphs: [
      "标准单次借用期限不超过七个自然日，跨周活动须在备注栏说明原因。",
      "每次借用最多可续借一次，续借手续须在原定到期前一个工作日办理。",
      "逾期未归还且未办理续借的部门，将被暂停下月优先预约资格。",
      "所有便携麦克风在出库前须完成满电核验，电量低于百分之八十不得发放。",
    ],
  },
  {
    heading: "三、归还验收与损坏处理",
    paragraphs: [
      "归还时，借用人和库管员须共同核对配件清单并签署电子交接记录。",
      "设备外观出现严重划痕或零件缺失的，应当在交接单上拍照留痕。",
      "因人为操作不当造成核心部件损坏的，责任部门须承担相应维修费用。",
      "正常使用导致的易耗品老化属于免责范围，由后勤保障组统一更换。",
    ],
  },
];

const SAMPLE_TABLE: string[][] = [
  ["物资类别", "单次上限", "归还检查重点"],
  ["折叠展板", "八块", "支架锁扣与画面折痕"],
  ["无线翻页笔", "四支", "USB接收器与电池仓"],
  ["便携音箱", "两套", "充电线缆与啸叫测试"],
];

function cell(text: string, bold = false): TableCell {
  return new TableCell({
    width: { size: 33, type: WidthType.PERCENTAGE },
    children: [
      new Paragraph({
        children: [new TextRun({ text, bold })],
      }),
    ],
  });
}

/** 在浏览器端实时生成结构完整的示例 DOCX，直接走真实上传与解析流程。 */
export async function createSampleDocumentFile(): Promise<File> {
  const children: (Paragraph | Table)[] = [
    new Paragraph({
      text: "展具借用管理办法（示例）",
      heading: HeadingLevel.HEADING_1,
    }),
    new Paragraph({
      text: "本文件为免 Key 模拟体验版内置的虚构培训制度示例，用于演示文档解析、考点抽取、人工审校与双 Word 导出流程。",
    }),
  ];

  for (const section of SAMPLE_SECTIONS) {
    children.push(
      new Paragraph({
        text: section.heading,
        heading: HeadingLevel.HEADING_2,
      }),
    );
    for (const line of section.paragraphs) {
      children.push(new Paragraph({ text: line }));
    }
  }

  children.push(
    new Paragraph({
      text: "四、常用物资配额速查",
      heading: HeadingLevel.HEADING_2,
    }),
  );
  children.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: SAMPLE_TABLE.map(
        (row, index) => new TableRow({ children: row.map((text) => cell(text, index === 0)) }),
      ),
    }),
  );

  const doc = new Document({
    sections: [{ children }],
  });
  const blob = await Packer.toBlob(doc);
  return new File([blob], SAMPLE_DOC_NAME, {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}
