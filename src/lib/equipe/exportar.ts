/** Exporta linhas (primeira = cabeçalho) em CSV ou Excel. */
export async function exportar(nome: string, linhas: (string | number)[][], formato: "csv" | "xlsx") {
  const XLSX = await import("xlsx"); // carregado só quando alguém exporta
  // Texto que começa com =, +, -, @ vira fórmula no Excel: neutraliza.
  const seguras = linhas.map((l) => l.map((v) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v)));
  const planilha = XLSX.utils.aoa_to_sheet(seguras);
  if (formato === "xlsx") {
    const livro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(livro, planilha, "Relatório");
    XLSX.writeFile(livro, `${nome}.xlsx`);
    return;
  }
  const blob = new Blob(["﻿" + XLSX.utils.sheet_to_csv(planilha, { FS: ";" })], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${nome}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
