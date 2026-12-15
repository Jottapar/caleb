import { Box, Flex, Heading, Stack, Table, Text } from "@chakra-ui/react";

import { CompanyLogo } from "../../../shared/components/ui/CompanyLogo";
import { PrintSheet } from "../../../shared/components/ui/PrintSheet";
import { formatCop, formatQuantity } from "../../../shared/lib/formatters";
import { useCurrentUser } from "../../auth";
import type { Company } from "../../company";
import { condicionLabel } from "../../../shared/lib/conditionLabel";
import type { Receipt } from "../types";

type Props = {
  receipt: Receipt;
  company: Company | undefined; // undefined mientras carga GET /company
};

// El comprobante para el cliente, en tamaño carta (historia 4f). Solo sale al imprimir.
export function ReceiptPrintSheet({ receipt, company }: Props) {
  // El logo sale de /auth/me, la misma consulta del encabezado (historia 4g)
  const me = useCurrentUser();
  const logoVersion = me.data?.logo_version ?? "";

  return (
    <PrintSheet margin="15mm">
      <Box as="section" aria-label={`Recibo ${receipt.numero} para imprimir`}>
        <Stack gap="4">
          {company && (
            <Flex gap="4" align="center">
              {/* El logo ya es cuadrado (se recorta 1:1 al subirlo); con alto y ancho iguales no se deforma */}
              {logoVersion && <CompanyLogo version={logoVersion} h="2cm" w="2cm" />}
              <Stack gap="0">
                <Heading size="md">{company.nombre}</Heading>
                <Text>NIT: {company.documento_fiscal}</Text>
                <Text>{company.direccion}</Text>
                <Text>Teléfono: {company.telefono}</Text>
                <Text>Correo: {company.email}</Text>
              </Stack>
            </Flex>
          )}

          <Stack gap="0">
            {/* Un cancelado también se imprime, marcado para que nadie lo tome como válido (historia 4k) */}
            <Flex gap="3" align="baseline">
              <Heading size="lg">Recibo {receipt.numero}</Heading>
              {receipt.estado === "anulado" && (
                <Text fontSize="lg" fontWeight="bold" textTransform="uppercase">
                  Cancelado
                </Text>
              )}
            </Flex>
            <Text>Fecha: {receipt.fecha}</Text>
            <Text>Condición: {condicionLabel(receipt.condicion)}</Text>
            {/* De contado la API manda el vencimiento igual a la fecha: no aporta nada */}
            {receipt.condicion === "credito" && <Text>Vence: {receipt.fecha_vencimiento}</Text>}
          </Stack>

          {/* Los datos del cliente vienen en el recibo, aunque el cliente esté eliminado (historia 4k) */}
          <Stack gap="0">
            <Text>Cliente: {receipt.cliente_nombre}</Text>
            <Text>Documento: {receipt.cliente_documento}</Text>
            <Text>Correo: {receipt.cliente_email}</Text>
            <Text>Teléfono: {receipt.cliente_telefono}</Text>
            <Text>Dirección: {receipt.cliente_direccion}</Text>
          </Stack>

          {/* Para el cliente, solo hasta el total de cada línea: nunca el costo ni el margen */}
          <Table.Root size="sm">
            <Table.Header>
              <Table.Row>
                <Table.ColumnHeader>Descripción</Table.ColumnHeader>
                <Table.ColumnHeader>Cantidad</Table.ColumnHeader>
                <Table.ColumnHeader>Precio</Table.ColumnHeader>
                <Table.ColumnHeader>Impuesto</Table.ColumnHeader>
                <Table.ColumnHeader>Total</Table.ColumnHeader>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {[
                ...receipt.lineas.map((linea) => ({ ...linea, key: `item-${linea.id}` })),
                ...receipt.lineas_fichas.map((linea) => ({ ...linea, key: `ficha-${linea.id}` })),
              ].map((linea) => (
                <Table.Row key={linea.key}>
                  <Table.Cell>{linea.descripcion}</Table.Cell>
                  <Table.Cell>{formatQuantity(linea.cantidad)}</Table.Cell>
                  <Table.Cell>{formatCop(linea.precio_unitario)}</Table.Cell>
                  {/* "19.00" → "19 %" */}
                  <Table.Cell>{formatQuantity(linea.impuesto_porcentaje)} %</Table.Cell>
                  <Table.Cell>{formatCop(linea.total_linea)}</Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Root>

          <Stack gap="0" alignItems="flex-end">
            <Text>Subtotal: {formatCop(receipt.subtotal)}</Text>
            <Text>Impuestos: {formatCop(receipt.impuestos_total)}</Text>
            <Text fontWeight="bold">Total: {formatCop(receipt.total)}</Text>
          </Stack>

          {receipt.notas && <Text>Notas: {receipt.notas}</Text>}
        </Stack>
      </Box>
    </PrintSheet>
  );
}
