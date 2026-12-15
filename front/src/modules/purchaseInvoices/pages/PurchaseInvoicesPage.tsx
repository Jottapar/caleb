import {
  Button,
  Center,
  Heading,
  HStack,
  Spinner,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useState } from "react";

import { TablePagination } from "../../../shared/components/ui/TablePagination";
import { backendMessage } from "../../../shared/lib/backendMessage";
import { useItems } from "../../items/hooks/useItems";
import { useThirdParties } from "../../thirdParties";
import { CreatePurchaseInvoiceDialog } from "../components/CreatePurchaseInvoiceDialog";
import { PurchaseInvoiceDetailDialog } from "../components/PurchaseInvoiceDetailDialog";
import { PurchaseInvoiceTable } from "../components/PurchaseInvoiceTable";
import { useCreatePurchaseInvoice } from "../hooks/useCreatePurchaseInvoice";
import { usePurchaseInvoices } from "../hooks/usePurchaseInvoices";
import type { PurchaseInvoice, PurchaseInvoiceCreate } from "../types";

const GENERIC_CREATE_ERROR =
  "No se pudo registrar la compra. Intenta de nuevo.";

export function PurchaseInvoicesPage() {
  const purchaseInvoices = usePurchaseInvoices();
  const thirdParties = useThirdParties();
  const items = useItems();
  const createPurchaseInvoice = useCreatePurchaseInvoice();
  const [creating, setCreating] = useState(false);
  // El número de la última compra registrada, para avisar que quedó guardada ("" = sin aviso).
  // Mientras no exista la lista de compras (historia 8b), este aviso es lo único que la confirma.
  const [registrada, setRegistrada] = useState("");
  // La compra cuyo detalle está abierto (null = ninguno)
  const [viewing, setViewing] = useState<PurchaseInvoice | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const compras = purchaseInvoices.data ?? [];
  const totalPages = Math.max(1, Math.ceil(compras.length / pageSize));
  // Si la página quedó fuera de rango (por ejemplo, al ampliar a 50), se muestra la última
  const currentPage = Math.min(page, totalPages);
  const pageCompras = compras.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  function handlePageSizeChange(newPageSize: number) {
    setPageSize(newPageSize);
    setPage(1);
  }

  const suppliers = (thirdParties.data ?? []).filter(
    (tercero) => tercero.tipo === "proveedor" && tercero.activo,
  );
  // Se compran productos e insumos por igual: solo cuenta que estén activos
  const activeItems = (items.data ?? []).filter((item) => item.activo);

  function handleOpen() {
    createPurchaseInvoice.reset();
    setCreating(true);
  }

  function handleConfirm(data: PurchaseInvoiceCreate) {
    createPurchaseInvoice.mutate(data, {
      onSuccess: (compra) => {
        setCreating(false);
        setRegistrada(compra.numero_documento);
      },
    });
  }

  const errorMessage = createPurchaseInvoice.isError
    ? (backendMessage(createPurchaseInvoice.error) ?? GENERIC_CREATE_ERROR)
    : null;

  return (
    <Stack gap="4">
      <HStack justify="space-between">
        <Heading>Compras</Heading>
        <Button onClick={handleOpen}>Registrar compra</Button>
      </HStack>
      {registrada && (
        <Text color="green.600">Compra {registrada} registrada</Text>
      )}
      {purchaseInvoices.isPending && (
        <Center py="8">
          <Spinner />
        </Center>
      )}
      {purchaseInvoices.isError && (
        <Text color="fg.error">
          No pudimos cargar tus compras. Intenta de nuevo.
        </Text>
      )}
      {purchaseInvoices.data && compras.length === 0 && (
        <Text color="fg.muted">No tienes compras registradas</Text>
      )}
      {compras.length > 0 && (
        <>
          <PurchaseInvoiceTable
            purchaseInvoices={pageCompras}
            onView={setViewing}
          />
          <TablePagination
            itemsPerPageLabel="Compras por página"
            count={compras.length}
            page={currentPage}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={handlePageSizeChange}
          />
        </>
      )}
      {viewing && (
        <PurchaseInvoiceDetailDialog
          purchaseInvoice={viewing}
          onClose={() => setViewing(null)}
        />
      )}
      {creating && (
        <CreatePurchaseInvoiceDialog
          suppliers={suppliers}
          items={activeItems}
          onConfirm={handleConfirm}
          onClose={() => setCreating(false)}
          isSubmitting={createPurchaseInvoice.isPending}
          errorMessage={errorMessage}
        />
      )}
    </Stack>
  );
}
