import { code128, drawingSVG } from "@bwip-js/browser";

// El codigo de barras de un producto es su mismo codigo, en Code 128 (reglas en
// "02. Reglas del Negocio", «Código de barras y etiqueta»). Se importa solo code128 de bwip-js
// para no cargar sus 100+ formatos; el dia que haga falta un QR se importa `qrcode` igual.
//
// Lo que un lector escribe tal cual: letras sin tilde, numeros, espacio y simbolos basicos
// (ASCII imprimible). Con una tilde o una ñ bwip-js igual dibuja barras, pero el lector
// escribiria otra cosa; por eso se revisa antes en vez de esperar un error.
const LEGIBLE_POR_LECTOR = /^[\x20-\x7E]+$/;

// "HAR-001"   → "data:image/svg+xml;charset=utf-8,%3Csvg..." (listo para el src de un <img>)
// "AZÚCAR-01" → null (no cabe en un codigo de barras)
export function code128ImageSrc(codigo: string): string | null {
  if (!LEGIBLE_POR_LECTOR.test(codigo)) {
    return null;
  }
  const svg = code128(
    {
      bcid: "code128",
      text: codigo,
      scale: 2,
      height: 8, // alto de las barras, en milimetros
      // Espacio en blanco a cada lado: sin el, un lector no sabe donde empieza el codigo
      paddingwidth: 10,
    },
    drawingSVG(),
  );
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
