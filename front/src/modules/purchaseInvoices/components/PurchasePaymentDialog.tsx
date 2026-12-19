import {
  Button,
  Dialog,
  Field,
  HStack,
  Input,
  NativeSelect,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useState } from "react";

import { backendMessage } from "../../../shared/lib/backendMessage";
import { formatCop } from "../../../shared/lib/formatters";
import { useBanks } from "../../thirdParties/hooks/useBanks";
import { useRegisterPurchasePayment } from "../hooks/useRegisterPurchasePayment";
import type { PurchaseInvoice } from "../types";

const GENERIC_ERROR = "No se pudo registrar el abono. Intenta de nuevo.";

// El valor de la opción «cuenta del proveedor» en el desplegable. Las demás opciones usan como
// valor el propio medio: "Efectivo" o el nombre del banco.
const SUPPLIER_ACCOUNT = "cuenta";

type Props = {
  purchaseInvoice: PurchaseInvoice;
  onClose: () => void;
};

// La ventana para registrar un abono a una cuenta por pagar (historia 9b). Pide el monto, el medio
// de pago y la referencia (historia 9f) y una nota opcional; la fecha la pone el backend. Las reglas (mayor que 0, hasta 2 decimales, no más
// que la deuda) las valida el backend, y su mensaje se muestra tal cual.
export function PurchasePaymentDialog({ purchaseInvoice, onClose }: Props) {
  const registerPayment = useRegisterPurchasePayment();
  const [monto, setMonto] = useState("");
  const [nota, setNota] = useState("");
  const banks = useBanks();
  const cuenta = purchaseInvoice.proveedor_cuenta;
  // Si el proveedor tiene cuenta, la ventana abre con ella elegida; si no, sin elegir (historia 9f)
  const [medioOption, setMedioOption] = useState(cuenta ? SUPPLIER_ACCOUNT : "");
  const [referencia, setReferencia] = useState("");
  const errorMessage = registerPayment.isError
    ? (backendMessage(registerPayment.error) ?? GENERIC_ERROR)
    : null;

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    // La cuenta del proveedor se manda como su banco y su número; lo demás, sin número de cuenta
    const usaCuenta = medioOption === SUPPLIER_ACCOUNT && cuenta;
    registerPayment.mutate(
      {
        purchaseInvoiceId: purchaseInvoice.id,
        monto,
        nota,
        medio: usaCuenta ? cuenta.banco : medioOption,
        numero_cuenta: usaCuenta ? cuenta.numero_cuenta : "",
        referencia,
      },
      { onSuccess: onClose },
    );
  }

  return (
    <Dialog.Root open onOpenChange={(details) => !details.open && onClose()}>
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>Abono a la compra {purchaseInvoice.numero_documento}</Dialog.Title>
          </Dialog.Header>
          <Dialog.Body>
            <Stack asChild gap="4">
              <form noValidate onSubmit={handleSubmit}>
                <Text>Deuda: {formatCop(purchaseInvoice.saldo)}</Text>
                <Field.Root required>
                  <Field.Label>Monto</Field.Label>
                  <Input
                    inputMode="decimal"
                    value={monto}
                    onChange={(event) => setMonto(event.target.value)}
                  />
                </Field.Root>
                <Field.Root required>
                  <Field.Label>Medio de pago</Field.Label>
                  <NativeSelect.Root>
                    <NativeSelect.Field
                      value={medioOption}
                      onChange={(event) => setMedioOption(event.target.value)}
                    >
                      <option value="">Elige un medio</option>
                      {cuenta && (
                        <option value={SUPPLIER_ACCOUNT}>
                          {cuenta.banco} · {cuenta.numero_cuenta}
                        </option>
                      )}
                      <option value="Efectivo">Efectivo</option>
                      {(banks.data ?? []).map((bank) => (
                        <option key={bank.id} value={bank.nombre}>
                          {bank.nombre}
                        </option>
                      ))}
                    </NativeSelect.Field>
                  </NativeSelect.Root>
                </Field.Root>
                <Field.Root>
                  <Field.Label>Referencia</Field.Label>
                  <Input value={referencia} onChange={(event) => setReferencia(event.target.value)} />
                </Field.Root>
                <Field.Root>
                  <Field.Label>Nota</Field.Label>
                  <Input value={nota} onChange={(event) => setNota(event.target.value)} />
                </Field.Root>
                {errorMessage && <Text color="fg.error">{errorMessage}</Text>}
                <HStack>
                  <Button type="submit" colorPalette="brand" loading={registerPayment.isPending}>
                    Registrar abono
                  </Button>
                  <Button type="button" variant="outline" onClick={onClose}>
                    Cancelar
                  </Button>
                </HStack>
              </form>
            </Stack>
          </Dialog.Body>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
}
