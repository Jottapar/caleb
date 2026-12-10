import type { ReactNode } from "react";
import { createPortal } from "react-dom";

// Hoja que no se ve en pantalla y es lo unico que sale al imprimir, en tamaño carta.
// Vive directo en <body>: las ventanas de Chakra son una capa fija con el scroll bloqueado y
// cortarian lo impreso despues de la primera pagina.
const PRINT_CSS = `
.print-sheet { display: none; }
@media print {
  body > *:not(.print-sheet) { display: none !important; }
  .print-sheet { display: block; }
}
`;

type Props = {
  margin: string; // → "12.7mm 4.8mm" (margen de la pagina impresa, como en CSS)
  children: ReactNode;
};

export function PrintSheet({ margin, children }: Props) {
  return (
    <>
      <style>{`${PRINT_CSS}\n@media print { @page { size: letter; margin: ${margin}; } }`}</style>
      {createPortal(<div className="print-sheet">{children}</div>, document.body)}
    </>
  );
}
