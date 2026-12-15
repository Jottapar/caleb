import { Box, Button, Dialog, Field, HStack, Image, Input, Stack, Text } from "@chakra-ui/react";
import { useState } from "react";

import { PrintSheet } from "../../../shared/components/ui/PrintSheet";
import { code128ImageSrc } from "../barcode";

// Lo que imprime una etiqueta, ya escrito: sirve igual para un producto y para una ficha tecnica.
// El precio llega armado porque cambia segun quien sea: «3.500 COP / kg» o «25.000 COP».
export type LabelData = {
  nombre: string;
  codigo: string;
  precio: string;
  // El código de barras del fabricante (historia 3x). Solo productos e insumos que lo tienen;
  // sin él, la etiqueta lleva un solo código de barras.
  codigoFabricante?: string;
};

// Medidas de la hoja de stickers comun de 30 por carta: 3 columnas x 10 filas de 66,7 x 25,4 mm.
// No hace falta esconderla en pantalla: PrintSheet ya la muestra solo al imprimir.
const LABELS_CSS = `
.labels-print {
  display: grid;
  grid-template-columns: repeat(3, 66.7mm);
  grid-auto-rows: 25.4mm;
  column-gap: 3.2mm;
  margin: 0;
  padding: 0;
  list-style: none;
}
/* Borde punteado como guia de corte; va por dentro de la medida para no descuadrar la grilla */
.labels-print li {
  box-sizing: border-box;
  overflow: hidden;
  break-inside: avoid;
  padding: 1.5mm 3mm;
  border: 0.2mm dashed #999;
}
`;

type LabelProps = {
  label: LabelData;
  codigoDeBarras: string;
  codigoFabricanteDeBarras: string | null;
};

function ProductLabel({ label, codigoDeBarras, codigoFabricanteDeBarras }: LabelProps) {
  // Con código del fabricante van los dos lado a lado, cada uno con su código escrito debajo:
  // el de Caleb a la izquierda (historia 3x). Las barras conservan su altura; al lector le
  // importa más la altura que el ancho.
  if (label.codigoFabricante && codigoFabricanteDeBarras) {
    return (
      <Box as="li" borderWidth="1px" borderRadius="sm" padding="2">
        <Text fontSize="sm" fontWeight="medium" truncate>
          {label.nombre}
        </Text>
        <HStack gap="1" align="start">
          {[
            { codigo: label.codigo, src: codigoDeBarras },
            { codigo: label.codigoFabricante, src: codigoFabricanteDeBarras },
          ].map(({ codigo, src }) => (
            <Stack key={codigo} gap="0" flex="1" minW="0" align="center">
              <Image src={src} alt={`Código de barras ${codigo}`} width="full" height="8" fit="contain" />
              <Text fontSize="2xs">{codigo}</Text>
            </Stack>
          ))}
        </HStack>
        <Text fontSize="xs" textAlign="right">
          {label.precio}
        </Text>
      </Box>
    );
  }

  return (
    <Box as="li" borderWidth="1px" borderRadius="sm" padding="2">
      <Text fontSize="sm" fontWeight="medium" truncate>
        {label.nombre}
      </Text>
      <Image
        src={codigoDeBarras}
        alt={`Código de barras ${label.codigo}`}
        width="full"
        height="10"
        fit="contain"
      />
      <HStack justify="space-between" fontSize="xs">
        <Text>{label.codigo}</Text>
        <Text>{label.precio}</Text>
      </HStack>
    </Box>
  );
}

type Props = {
  label: LabelData;
  onClose: () => void;
};

export function ProductLabelsDialog({ label, onClose }: Props) {
  const [copias, setCopias] = useState("1");
  const cantidad = Number(copias) || 0;
  // Se genera una vez y se repite en cada etiqueta: todas llevan el mismo codigo
  const codigoDeBarras = code128ImageSrc(label.codigo);
  // El del fabricante es solo números: siempre cabe en un código de barras
  const codigoFabricanteDeBarras = label.codigoFabricante
    ? code128ImageSrc(label.codigoFabricante)
    : null;
  const etiquetas = codigoDeBarras
    ? Array.from({ length: cantidad }, (_, indice) => (
        <ProductLabel
          key={indice}
          label={label}
          codigoDeBarras={codigoDeBarras}
          codigoFabricanteDeBarras={codigoFabricanteDeBarras}
        />
      ))
    : [];

  return (
    <>
      <style>{LABELS_CSS}</style>
      <PrintSheet margin="12.7mm 4.8mm">
        <ul className="labels-print">{etiquetas}</ul>
      </PrintSheet>

      <Dialog.Root open size="xl" onOpenChange={(details) => !details.open && onClose()}>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>Etiquetas de {label.nombre}</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              <Stack gap="4">
                <Field.Root maxW="40">
                  <Field.Label>Copias</Field.Label>
                  <Input
                    inputMode="numeric"
                    value={copias}
                    // Solo digitos: las copias son un numero entero
                    onChange={(event) => setCopias(event.target.value.replace(/\D/g, ""))}
                  />
                </Field.Root>

                {!codigoDeBarras && (
                  <Text color="fg.error">
                    Este código tiene caracteres que no caben en un código de barras (tildes o ñ).
                    Cámbialo para imprimir su etiqueta.
                  </Text>
                )}

                {/* Vista previa en pantalla; lo que sale al papel es la hoja de arriba */}
                <Box as="ul" listStyleType="none" display="grid" gridTemplateColumns="repeat(3, 1fr)" gap="2">
                  {etiquetas}
                </Box>
              </Stack>
            </Dialog.Body>
            <Dialog.Footer>
              <Button variant="outline" onClick={onClose}>
                Cerrar
              </Button>
              <Button colorPalette="brand" disabled={cantidad === 0 || !codigoDeBarras} onClick={() => window.print()}>
                Imprimir
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Dialog.Root>
    </>
  );
}
