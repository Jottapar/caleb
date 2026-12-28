import { Button, Field, Heading, Input, NativeSelect, Stack, Text } from "@chakra-ui/react";
import { useState, type FormEvent } from "react";

import { backendMessage } from "../../../shared/lib/backendMessage";
import { useEntryTypes } from "../../entryTypes";
import { useBanks } from "../../thirdParties";
import { useCreateEntry } from "../hooks/useCreateEntry";

const EMPTY = {
  tipoEntradaId: "",
  fecha: "",
  monto: "",
  medio: "",
  descripcion: "",
  referencia: "",
};

const GENERIC_ERROR = "No se pudo registrar la entrada. Intenta de nuevo.";

export function EntriesPage() {
  const entryTypes = useEntryTypes();
  const banks = useBanks();
  const createEntry = useCreateEntry();
  const [values, setValues] = useState(EMPTY);

  function change(field: keyof typeof EMPTY, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    // Se manda tal cual: las reglas (obligatorios, monto, fecha, medio) las valida el backend
    createEntry.mutate(
      {
        tipo_entrada_id: Number(values.tipoEntradaId),
        fecha: values.fecha,
        monto: values.monto,
        medio: values.medio,
        descripcion: values.descripcion,
        referencia: values.referencia,
      },
      { onSuccess: () => setValues(EMPTY) },
    );
  }

  return (
    <Stack gap="6">
      <Heading size="xl">Entradas</Heading>

      <form noValidate onSubmit={handleSubmit}>
        <Stack gap="4" maxW="md">
          <Field.Root>
            <Field.Label>Tipo de entrada</Field.Label>
            <NativeSelect.Root>
              <NativeSelect.Field
                value={values.tipoEntradaId}
                onChange={(event) => change("tipoEntradaId", event.target.value)}
              >
                <option value="">Elige un tipo de entrada</option>
                {(entryTypes.data ?? []).map((tipo) => (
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
                {(banks.data ?? []).map((bank) => (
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

          {createEntry.isError && (
            <Text color="fg.error">{backendMessage(createEntry.error) ?? GENERIC_ERROR}</Text>
          )}
          {createEntry.isSuccess && <Text color="fg.success">Entrada registrada</Text>}

          <Button type="submit" colorPalette="brand" alignSelf="start" loading={createEntry.isPending}>
            Registrar entrada
          </Button>
        </Stack>
      </form>
    </Stack>
  );
}
