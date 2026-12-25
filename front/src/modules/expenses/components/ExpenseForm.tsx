import {
  Button,
  Field,
  Input,
  NativeSelect,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useState, type FormEvent } from "react";

import type { ExpenseType } from "../../expenseTypes";
import type { ThirdParty } from "../../thirdParties";
import type { ExpenseCreate } from "../types";

type Props = {
  expenseTypes: ExpenseType[];
  creditors: ThirdParty[];
  // `documento` es el archivo elegido en «Documento», o null si no se eligió ninguno
  onSubmit: (data: ExpenseCreate, documento: File | null) => void;
  isSubmitting: boolean;
  errorMessage: string | null;
};

const EMPTY = {
  tipoGastoId: "",
  terceroId: "",
  numeroDocumento: "",
  descripcion: "",
  monto: "",
  fecha: "",
  condicion: "",
  fechaVencimiento: "",
};

export function ExpenseForm({
  expenseTypes,
  creditors,
  onSubmit,
  isSubmitting,
  errorMessage,
}: Props) {
  const [values, setValues] = useState(EMPTY);
  const [documento, setDocumento] = useState<File | null>(null);

  function change(field: keyof typeof EMPTY, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    // Se manda tal cual: las reglas (obligatorios, monto, fecha, repetidos) las valida el backend
    onSubmit(
      {
        tipo_gasto_id: Number(values.tipoGastoId),
        tercero_id: Number(values.terceroId),
        numero_documento: values.numeroDocumento,
        descripcion: values.descripcion,
        monto: values.monto,
        fecha: values.fecha,
        condicion: values.condicion,
        // A contado vence el mismo día: el vencimiento solo viaja a crédito
        ...(values.condicion === "credito" && {
          fecha_vencimiento: values.fechaVencimiento,
        }),
      },
      documento,
    );
  }

  return (
    <form noValidate onSubmit={handleSubmit}>
      <Stack gap="4" maxW="md">
        <Field.Root>
          <Field.Label>Documento</Field.Label>
          <Input
            type="file"
            // Lo que el navegador deja elegir; el backend igual revisa el tipo real del archivo
            accept="image/jpeg,image/png,image/webp,application/pdf"
            onChange={(event) => setDocumento(event.target.files?.[0] ?? null)}
          />
          <Field.HelperText>
            Opcional: la foto o el PDF de la factura.
          </Field.HelperText>
        </Field.Root>

        <Field.Root>
          <Field.Label>Fecha</Field.Label>
          <Input
            type="date"
            value={values.fecha}
            onChange={(event) => change("fecha", event.target.value)}
          />
        </Field.Root>

        <Field.Root>
          <Field.Label>Número de factura</Field.Label>
          <Input
            value={values.numeroDocumento}
            onChange={(event) => change("numeroDocumento", event.target.value)}
          />
        </Field.Root>

        <Field.Root>
          <Field.Label>Acreedor</Field.Label>
          <NativeSelect.Root>
            <NativeSelect.Field
              value={values.terceroId}
              onChange={(event) => change("terceroId", event.target.value)}
            >
              <option value="">Elige un acreedor</option>
              {creditors.map((creditor) => (
                <option key={creditor.id} value={creditor.id}>
                  {creditor.nombre}
                </option>
              ))}
            </NativeSelect.Field>
          </NativeSelect.Root>
        </Field.Root>

        <Field.Root>
          <Field.Label>Descripción</Field.Label>
          <Input
            value={values.descripcion}
            onChange={(event) => change("descripcion", event.target.value)}
          />
        </Field.Root>

        <Field.Root>
          <Field.Label>Monto</Field.Label>
          <Input
            inputMode="numeric"
            value={values.monto}
            // Solo digitos: lo que no es numero (puntos, letras, espacios) se descarta al escribir
            onChange={(event) =>
              change("monto", event.target.value.replace(/\D/g, ""))
            }
          />
        </Field.Root>

        <Field.Root>
          <Field.Label>Tipo de gasto</Field.Label>
          <NativeSelect.Root>
            <NativeSelect.Field
              value={values.tipoGastoId}
              onChange={(event) => change("tipoGastoId", event.target.value)}
            >
              <option value="">Elige un tipo de gasto</option>
              {expenseTypes.map((tipo) => (
                <option key={tipo.id} value={tipo.id}>
                  {tipo.nombre}
                </option>
              ))}
            </NativeSelect.Field>
          </NativeSelect.Root>
        </Field.Root>

        <Field.Root>
          <Field.Label>Condición</Field.Label>
          <NativeSelect.Root>
            <NativeSelect.Field
              value={values.condicion}
              onChange={(event) => change("condicion", event.target.value)}
            >
              <option value="">Elige la condición</option>
              <option value="contado">Contado</option>
              <option value="credito">Crédito</option>
            </NativeSelect.Field>
          </NativeSelect.Root>
        </Field.Root>

        {values.condicion === "credito" && (
          <Field.Root>
            <Field.Label>Vencimiento</Field.Label>
            <Input
              type="date"
              value={values.fechaVencimiento}
              onChange={(event) =>
                change("fechaVencimiento", event.target.value)
              }
            />
          </Field.Root>
        )}

        {errorMessage && <Text color="fg.error">{errorMessage}</Text>}

        <Button
          type="submit"
          colorPalette="brand"
          alignSelf="start"
          loading={isSubmitting}
        >
          Registrar gasto
        </Button>
      </Stack>
    </form>
  );
}
