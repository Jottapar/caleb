import { Button, Heading, HStack, Stack, Text } from "@chakra-ui/react";
import { useState } from "react";

import { backendMessage } from "../../../shared/lib/backendMessage";
import { useItems } from "../../items/hooks/useItems";
import { useThirdParties } from "../../thirdParties";
import { CreatePurchaseInvoiceDialog } from "../components/CreatePurchaseInvoiceDialog";
import { useCreatePurchaseInvoice } from "../hooks/useCreatePurchaseInvoice";
import type { PurchaseInvoiceCreate } from "../types";

const GENERIC_CREATE_ERROR =
  "No se pudo registrar la compra. Intenta de nuevo.";

export function PurchaseInvoicesPage() {
  const thirdParties = useThirdParties();
  const items = useItems();
  const createPurchaseInvoice = useCreatePurchaseInvoice();
  const [creating, setCreating] = useState(false);
  // El número de la última compra registrada, para avisar que quedó guardada ("" = sin aviso).
  // Mientras no exista la lista de compras (historia 8b), este aviso es lo único que la confirma.
  const [registrada, setRegistrada] = useState("");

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
      <Text color="fg.muted">La lista de compras llega pronto.</Text>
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
