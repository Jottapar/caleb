// Lado más largo, en píxeles, con que se envía la foto de una factura (historia 10f). A este
// tamaño la factura se lee y el archivo queda en unos cientos de KB, lejos del tope de 5 MB.
const MAX_SIDE = 1600;

// Recibe el ancho y el alto de la foto original (→ 3000, 4000) y devuelve el tamaño con que se
// envía (→ { width: 1200, height: 1600 }): el lado más largo en 1600, sin deformarla. Una foto
// más pequeña no se agranda.
export function photoSize(
  width: number,
  height: number,
): { width: number; height: number } {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("No se pudo abrir la foto"));
    image.src = src;
  });
}

// Recibe la foto que eligió el usuario (un File, → "factura.jpg", 8 MB) y devuelve un File nuevo
// achicado a `photoSize`, sin recorte y con el mismo nombre. El navegador no siempre sabe
// codificar el tipo pedido: el File queda con el tipo que de verdad salió (a veces WebP).
export async function shrinkPhoto(file: File): Promise<File> {
  const src = URL.createObjectURL(file);
  try {
    const image = await loadImage(src);
    const { width, height } = photoSize(
      image.naturalWidth,
      image.naturalHeight,
    );
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("El navegador no pudo achicar la foto");
    }
    context.drawImage(image, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, file.type),
    );
    if (!blob) {
      throw new Error("El navegador no pudo achicar la foto");
    }
    return new File([blob], file.name, { type: blob.type });
  } finally {
    // La dirección temporal (blob:...) ocupa memoria hasta que se libera
    URL.revokeObjectURL(src);
  }
}
