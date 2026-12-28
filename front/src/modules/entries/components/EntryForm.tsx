import { Button, Field, Input, NativeSelect, Stack, Text } from "@chakra-ui/react";
import { useState, type FormEvent } from "react";

import type { EntryType } from "../../entryTypes";
import type { Bank } from "../../thirdParties";
import type { Entry, EntryCreate } from "../types";

type Props = {
  // Al editar (historia 11c), la entrada a corregir: el formulario empieza con sus datos
  entry?: Entry;
  entryTypes: EntryType[];
  banks: Bank[];
  onSubmit: (data: EntryCreate) => void;
  isSubmitting: boolean;
  errorMessage: string | null;
};

const EMPTY = {
  tipoEntradaId: "",
  fecha: "",
  monto: "",
  medio: "",
  descripcion: "",
  referencia: "",
};

// Los valores con que empieza el formulario: vacíos al registrar, los de la entrada al editar
function initialValues(entry?: Entry) {
  if (!entry) {
    return EMPTY;
  }
  return {
    tipoEntradaId: String(entry.tipo_entrada_id),
    fecha: entry.fecha,
    // "10000000.00" → "10000000": el campo solo acepta dígitos
    monto: entry.monto.split(".")[0],
    medio: entry.medio,
    descripcion: entry.descripcion,
    referencia: entry.referencia,
  };
}

export function EntryForm({
  entry,
  entryTypes,
  banks,
  onSubmit,
  isSubmitting,
  errorMessage,
}: Props) {
  const [values, setValues] = useState(() => initialValues(entry));

  function change(field: keyof typeof EMPTY, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    // Se manda tal cual: las reglas (obligatorios, monto, fecha, medio) las valida el backend
    onSubmit({
      tipo_entrada_id: Number(values.tipoEntradaId),
      fecha: values.fecha,
      monto: values.monto,
      medio: values.medio,
      descripcion: values.descripcion,
      referencia: values.referencia,
    });
  }

  return (
    <form noValidate onSubmit={handleSubmit}>
      <Stack gap="4">
        <Field.Root>
          <Field.Label>Tipo de entrada</Field.Label>
          <NativeSelect.Root>
            <NativeSelect.Field
              value={values.tipoEntradaId}
              onChange={(event) => change("tipoEntradaId", event.target.value)}
            >
              <option value="">Elige un tipo de entrada</option>
              {entryTypes.map((tipo) => (
                <option key={tipo.id} value={tipo.id}>
                  {tipo.nombre}
                </option>
              ))}
            </NativeSelect.Field>
          </NativeSelect.Root>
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
          <Field.Label>Monto</Field.Label>
          <Input
            inputMode="numeric"
            value={values.monto}
            // Solo dígitos: lo que no es número (puntos, letras, espacios) se descarta al escribir
            onChange={(event) => change("monto", event.target.value.replace(/\D/g, ""))}
          />
        </Field.Root>

        <Field.Root>
          <Field.Label>Medio</Field.Label>
          <NativeSelect.Root>
            <NativeSelect.Field
              value={values.medio}
              onChange={(event) => change("medio", event.target.value)}
            >
              <option value="">Elige un medio</option>
              <option value="Efectivo">Efectivo</option>
              {banks.map((bank) => (
                <option key={bank.id} value={bank.nombre}>
                  {bank.nombre}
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
          <Field.Label>Referencia</Field.Label>
          <Input
            value={values.referencia}
            onChange={(event) => change("referencia", event.target.value)}
          />
        </Field.Root>

        {errorMessage && <Text color="fg.error">{errorMessage}</Text>}

        <Button type="submit" colorPalette="brand" alignSelf="start" loading={isSubmitting}>
          {entry ? "Guardar cambios" : "Registrar entrada"}
        </Button>
      </Stack>
    </form>
  );
}
