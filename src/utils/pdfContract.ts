import { ContractRecord, LoanApplication } from '../shared/types';
import { formatCPF } from '../shared/validation';

export async function downloadContractPdf(application: LoanApplication, contract: ContractRecord): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 16;
  const maxWidth = pageWidth - margin * 2;
  let y = 18;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - 18) {
      doc.addPage();
      y = 18;
    }
  };

  // Header bar
  doc.setFillColor(8, 8, 8);
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setTextColor(255, 212, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('CREDVANCE', margin, 14);
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`CONTRATO DE EMPRÉSTIMO PESSOAL Nº ${contract.contractNumber}`, pageWidth - margin, 14, {
    align: 'right',
  });

  y = 32;
  doc.setTextColor(23, 23, 23);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Protocolo: ${application.protocol}   |   Titular: ${application.applicant.fullName}`, margin, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(90, 90, 90);
  doc.text(
    `CPF: ${formatCPF(application.applicant.cpf)}   |   Emitido em: ${new Date(contract.generatedAt).toLocaleString('pt-BR')}   |   SHA-256: ${contract.documentHashSha256.slice(0, 24)}...`,
    margin,
    y,
  );
  y += 8;
  doc.setDrawColor(210, 210, 210);
  doc.line(margin, y, pageWidth - margin, y);
  y += 8;

  for (const section of contract.sections) {
    ensureSpace(18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(8, 8, 8);
    doc.text(section.title, margin, y);
    y += 5.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(45, 45, 45);
    const paragraphs = section.body.split('\n');
    for (const para of paragraphs) {
      const lines = doc.splitTextToSize(para, maxWidth) as string[];
      for (const line of lines) {
        ensureSpace(5);
        doc.text(line, margin, y);
        y += 4.6;
      }
      y += 1;
    }
    y += 4;
  }

  // Electronic signature block
  ensureSpace(34);
  doc.setDrawColor(8, 8, 8);
  doc.setFillColor(248, 248, 248);
  doc.rect(margin, y, maxWidth, 30, 'FD');
  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(8, 8, 8);
  doc.text('REGISTRO DE FORMALIZAÇÃO ELETRÔNICA', margin + 4, y);
  y += 5.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);

  if (contract.signature) {
    doc.text(
      `Assinado eletronicamente por: ${contract.signature.signedByName} (${contract.signature.signedByCpfMasked})`,
      margin + 4,
      y,
    );
    y += 4.5;
    doc.text(
      `Data e hora: ${new Date(contract.signature.signedAt).toLocaleString('pt-BR')}   |   Consentimento: "${contract.signature.consentText}"`,
      margin + 4,
      y,
    );
    y += 4.5;
    doc.text(
      `Integridade SHA-256: ${contract.signature.documentHashSha256}`,
      margin + 4,
      y,
    );
  } else {
    doc.text('Documento aguardando formalização eletrônica pelo(a) MUTUÁRIO(A).', margin + 4, y);
  }

  doc.save(`CredVance-Contrato-${contract.contractNumber}.pdf`);
}
