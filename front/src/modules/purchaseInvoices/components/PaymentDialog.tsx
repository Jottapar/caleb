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

const GENERIC_ERROR = "No se pudo registrar el abono. Intenta de nuevo.";

// El valor de la opción «cuenta del tercero» en el desplegable. Las demás opciones usan como
// valor el propio medio: "Efectivo" o el nombre del banco.
const THIRD_PARTY_ACCOUNT = "cuenta";

// La cuenta registrada del proveedor o del acreedor → { banco: "Bancolombia", numero_cuenta: "0123" }
type PaymentAccount = { banco: string; numero_cuenta: string };

// Lo que la ventana entrega al guardar. La fecha no va: la pone el backend. medio va "" si no se
// eligió, y el backend lo rechaza con su mensaje.
export type PaymentFields = {
  monto: string;
  nota: string;
  medio: string;
  numero_cuenta: string;
  referencia: string;
};

type Props = {
  title: string; // → "Abono a la compra FAC-100" o "Abono al gasto FE-200"
  saldo: string; // la deuda, como la manda el backend: "12000.00"
  cuenta: PaymentAccount | null; // null si el tercero no tiene cuenta
  isPending: boolean;
  error: unknown; // el error de la última petición; null si no hubo
  onSubmit: (pago: PaymentFields) => void;
  onClose: () => void;
};

// La ventana para registrar un abono en Cuentas por pagar, a una compra (historias 9b y 9f) o a un
// gasto (historia 9j). Pide el monto, el medio de pago, la referencia y una nota opcional; la fecha
// la pone el backend. Quien la abre decide a dónde se envía (`onSubmit`) y le pasa el estado de esa
// petición. Las reglas (mayor que 0, hasta 2 decimales, no más que la deuda) las valida el backend,
// y su mensaje se muestra tal cual.
export function PaymentDialog({ title, saldo, cuenta, isPending, error, onSubmit, onClose }: Props) {
  const [monto, setMonto] = useState("");
  const [nota, setNota] = useState("");
  const banks = useBanks();
  // Si el tercero tiene cuenta, la ventana abre con ella elegida; si no, sin elegir (historia 9f)
  const [medioOption, setMedioOption] = useState(cuenta ? THIRD_PARTY_ACCOUNT : "");
  const [referencia, setReferencia] = useState("");
  const errorMessage = error ? (backendMessage(error) ?? GENERIC_ERROR) : null;

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    // La cuenta del tercero se manda como su banco y su número; lo demás, sin número de cuenta
    const usaCuenta = medioOption === THIRD_PARTY_ACCOUNT && cuenta;
    onSubmit({
      monto,
      nota,
      medio: usaCuenta ? cuenta.banco : medioOption,
      numero_cuenta: usaCuenta ? cuenta.numero_cuenta : "",
      referencia,
    });
  }

  return (
    <Dialog.Root open onOpenChange={(details) => !details.open && onClose()}>
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content>
          <Dialog.Header>
            <Dialog.Title>{title}</Dialog.Title>
          </Dialog.Header>
          <Dialog.Body>
            <Stack asChild gap="4">
              <form noValidate onSubmit={handleSubmit}>
                <Text>Deuda: {formatCop(saldo)}</Text>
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
                        <option value={THIRD_PARTY_ACCOUNT}>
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
                  <Button type="submit" colorPalette="brand" loading={isPending}>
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
