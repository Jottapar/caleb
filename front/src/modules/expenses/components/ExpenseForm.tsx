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
import { ThirdPartyCombobox, type ThirdPartyOption } from "../../thirdParties";
import type { Expense, ExpenseCreate } from "../types";

type Props = {
  // Al editar (historia 10c), el gasto a corregir: el formulario empieza con sus datos, la factura
  // no se puede cambiar y no aparecen ni «Documento» ni «Condición»
  expense?: Expense;
  expenseTypes: ExpenseType[];
  // `documento` es el archivo elegido en «Documento», o null si no se eligió ninguno
  onSubmit: (data: ExpenseCreate, documento: File | null) => void;
  isSubmitting: boolean;
  errorMessage: string | null;
};

const EMPTY = {
  tipoGastoId: "",
  numeroDocumento: "",
  descripcion: "",
  monto: "",
  fecha: "",
  condicion: "",
  fechaVencimiento: "",
};

// Los valores con que empieza el formulario: vacíos al registrar, los del gasto al editar
function initialValues(expense?: Expense) {
  if (!expense) {
    return EMPTY;
  }
  return {
    tipoGastoId: String(expense.tipo_gasto_id),
    numeroDocumento: expense.numero_documento,
    descripcion: expense.descripcion,
    // "200000.00" → "200000": el campo solo acepta dígitos
    monto: expense.monto.split(".")[0],
    fecha: expense.fecha,
    condicion: expense.condicion,
    fechaVencimiento: expense.fecha_vencimiento,
  };
}

export function ExpenseForm({
  expense,
  expenseTypes,
  onSubmit,
  isSubmitting,
  errorMessage,
}: Props) {
  const [values, setValues] = useState(() => initialValues(expense));
  const editing = expense !== undefined;
  const [documento, setDocumento] = useState<File | null>(null);
  // Al editar empieza con el acreedor que ya tiene el gasto, con el nombre que el gasto trae:
  // aunque hoy esté inactivo se puede mantener (el backend solo valida el acreedor si cambia).
  const [creditor, setCreditor] = useState<ThirdPartyOption | null>(
    expense ? { id: expense.tercero_id, nombre: expense.tercero_nombre } : null,
  );

  function change(field: keyof typeof EMPTY, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    // Se manda tal cual: las reglas (obligatorios, monto, fecha, repetidos) las valida el backend
    onSubmit(
      {
        tipo_gasto_id: Number(values.tipoGastoId),
        // Sin acreedor elegido viaja 0, como antes viajaba el desplegable vacío: lo rechaza el
        // backend, que es quien valida los obligatorios
        tercero_id: creditor?.id ?? 0,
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
        {!editing && (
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
        )}

        <Field.Root>
          <Field.Label>Fecha</Field.Label>
          <Input
            type="date"
            value={values.fecha}
            onChange={(event) => change("fecha", event.target.value)}
          />
        </Field.Root>

        <Field.Root disabled={editing}>
          <Field.Label>Número de factura</Field.Label>
          <Input
            value={values.numeroDocumento}
            onChange={(event) => change("numeroDocumento", event.target.value)}
          />
        </Field.Root>

        {/* Solo activos, como el proveedor de la compra */}
        <ThirdPartyCombobox
          label="Acreedor"
          placeholder="Elige un acreedor"
          tipo="acreedor"
          onlyActive
          selected={creditor}
          onSelect={setCreditor}
        />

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

        {!editing && (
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
        )}

        {/* También al editar un gasto a crédito: el vencimiento se corrige (historia 10c) */}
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
          {editing ? "Guardar cambios" : "Registrar gasto"}
        </Button>
      </Stack>
    </form>
  );
}
