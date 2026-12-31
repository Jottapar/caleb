import {
  Button,
  Center,
  Dialog,
  Heading,
  HStack,
  Spinner,
  Stack,
  Text,
} from "@chakra-ui/react";
import { useState } from "react";

import {
  type ConditionFilter,
  DocumentFilters,
} from "../../../shared/components/DocumentFilters";
import { backendMessage } from "../../../shared/lib/backendMessage";
import { TablePagination } from "../../../shared/components/ui/TablePagination";
import { useCompany } from "../../company";
import { useTaxes } from "../../taxes";
import { useTechnicalSheets } from "../../technicalSheets";
import {
  ThirdPartyCombobox,
  type ThirdParty,
  type ThirdPartyOption,
} from "../../thirdParties";
import { CreateReceiptDialog } from "../components/CreateReceiptDialog";
import { PrintReceiptDialog } from "../components/PrintReceiptDialog";
import { ReceiptDetailDialog } from "../components/ReceiptDetailDialog";
import { ReceiptTable } from "../components/ReceiptTable";
import { useCancelReceipt } from "../hooks/useCancelReceipt";
import { useCreateReceipt } from "../hooks/useCreateReceipt";
import { useReceipts } from "../hooks/useReceipts";
import type { Receipt, ReceiptCartLine } from "../types";

const GENERIC_CREATE_ERROR = "No se pudo emitir el recibo. Intenta de nuevo.";

// "todos" no es un estado: es la ausencia de filtro.
type StatusFilter = "todos" | "emitido" | "anulado";

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "emitido", label: "Activos" },
  { value: "anulado", label: "Cancelados" },
];

function getErrorMessage(isError: boolean, error: unknown) {
  if (!isError) {
    return null;
  }
  return backendMessage(error) ?? GENERIC_CREATE_ERROR;
}

type ReceiptFilterValues = {
  terceroId: string; // "" = todos los clientes
  desde: string; // "" = sin límite
  hasta: string;
  condicion: ConditionFilter;
  estado: StatusFilter;
};

// Filtra por cliente, condición, estado y fecha de emisión (desde y hasta, ambas inclusivas).
// Las fechas son texto "AAAA-MM-DD", así que comparar el texto es comparar las fechas.
function filterReceipts(receipts: Receipt[], filters: ReceiptFilterValues) {
  const { terceroId, desde, hasta, condicion, estado } = filters;
  return receipts.filter(
    (receipt) =>
      (!terceroId || receipt.tercero_id === Number(terceroId)) &&
      (condicion === "todas" || receipt.condicion === condicion) &&
      (estado === "todos" || receipt.estado === estado) &&
      (!desde || receipt.fecha >= desde) &&
      (!hasta || receipt.fecha <= hasta),
  );
}

// El más reciente primero: por fecha de emisión y, si empatan, el último creado.
function sortNewestFirst(receipts: Receipt[]) {
  return [...receipts].sort(
    (a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id,
  );
}

export function ReceiptsPage() {
  const receipts = useReceipts();
  const sheets = useTechnicalSheets();
  // El porcentaje de cada impuesto, para los totales del carrito (historia 4j)
  const taxes = useTaxes();
  // Los datos de la empresa van en el recibo impreso (historia 4f)
  const company = useCompany();
  const createReceipt = useCreateReceipt();
  const cancelReceipt = useCancelReceipt();
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  // El cliente elegido en «Crear Recibo», completo: la ventana muestra sus datos para confirmar
  const [cliente, setCliente] = useState<ThirdParty | null>(null);
  const [condicion, setCondicion] = useState("");
  const [fechaVencimiento, setFechaVencimiento] = useState("");
  const [cartLines, setCartLines] = useState<ReceiptCartLine[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  // El tercero del filtro, con su nombre para mostrarlo en el campo; null = todos
  const [clienteFilter, setClienteFilter] = useState<ThirdPartyOption | null>(null);
  const [desdeFilter, setDesdeFilter] = useState("");
  const [hastaFilter, setHastaFilter] = useState("");
  const [condicionFilter, setCondicionFilter] =
    useState<ConditionFilter>("todas");
  const [estadoFilter, setEstadoFilter] = useState<StatusFilter>("todos");
  const [viewingReceipt, setViewingReceipt] = useState<Receipt | null>(null);
  const [cancelingReceipt, setCancelingReceipt] = useState<Receipt | null>(
    null,
  );
  // El recibo recién creado, mientras se pregunta si imprimirlo (null: no hay pregunta abierta)
  const [printingReceipt, setPrintingReceipt] = useState<Receipt | null>(null);

  // Una ficha que no se vende solo va dentro de otras: no se ofrece en el recibo (historia 7g)
  const fichasVendibles = (sheets.data ?? []).filter((sheet) => sheet.activo && sheet.se_vende);

  // Primero se filtra y después se pagina: la página se corta del resultado filtrado.
  const filtered = sortNewestFirst(
    filterReceipts(receipts.data ?? [], {
      terceroId: clienteFilter ? String(clienteFilter.id) : "",
      desde: desdeFilter,
      hasta: hastaFilter,
      condicion: condicionFilter,
      estado: estadoFilter,
    }),
  );
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  // Si la página en la que estaba ya no existe (por un filtro nuevo), se muestra la última.
  const currentPage = Math.min(page, totalPages);
  const pageReceipts = filtered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );

  function handlePageSizeChange(newPageSize: number) {
    setPageSize(newPageSize);
    setPage(1);
  }

  // Con otro filtro los resultados son otros: se empieza desde la primera página.
  function handleClienteFilterChange(tercero: ThirdPartyOption | null) {
    setClienteFilter(tercero);
    setPage(1);
  }

  function handleDesdeFilterChange(fecha: string) {
    setDesdeFilter(fecha);
    setPage(1);
  }

  function handleHastaFilterChange(fecha: string) {
    setHastaFilter(fecha);
    setPage(1);
  }

  function handleCondicionFilterChange(condicion: ConditionFilter) {
    setCondicionFilter(condicion);
    setPage(1);
  }

  function handleEstadoFilterChange(estado: StatusFilter) {
    setEstadoFilter(estado);
    setPage(1);
  }

  function handleClearFilters() {
    setCondicionFilter("todas");
    setEstadoFilter("todos");
    setClienteFilter(null);
    setDesdeFilter("");
    setHastaFilter("");
    setPage(1);
  }

  function handleOpenCreateDialog() {
    // Cliente y condición empiezan vacíos para obligar al usuario a elegirlos
    setCliente(null);
    setCondicion("");
    setFechaVencimiento("");
    setIsCreateDialogOpen(true);
  }

  function handleCloseCreateDialog() {
    setIsCreateDialogOpen(false);
    setCartLines([]);
    createReceipt.reset();
  }

  // Un escaneo suma 1 a la línea de ese producto o ficha, o la crea con 1 (historia 3ab). La suma
  // vive aquí, con la función que recibe el carrito de ese momento, porque los escaneos llegan
  // uno tras otro y cada uno tarda lo de una búsqueda: si la cuenta se hiciera en la ventana,
  // dos escaneos seguidos leerían el mismo carrito viejo y el recibo quedaría con 1 en vez de 2.
  function handleScanCartLine(linea: Omit<ReceiptCartLine, "cantidad">) {
    setCartLines((lineas) => {
      const enCarrito = lineas.find((l) => l.kind === linea.kind && l.id === linea.id);
      if (!enCarrito) {
        return [...lineas, { ...linea, cantidad: "1" }];
      }
      // Conserva el precio que le hubieran cambiado a la línea
      return [
        ...lineas.filter((l) => l !== enCarrito),
        { ...enCarrito, cantidad: String(Number(enCarrito.cantidad) + 1) },
      ];
    });
  }

  function handleAddCartLine(linea: ReceiptCartLine) {
    // Si ya estaba, se reemplaza su cantidad: un producto o ficha no se repite en el carrito.
    setCartLines((lineas) => [
      ...lineas.filter((l) => !(l.kind === linea.kind && l.id === linea.id)),
      linea,
    ]);
  }

  // Cambia el precio en su sitio, sin mover la línea: reemplazarla la mandaría al final
  // mientras se escribe.
  function handleCartPriceChange(cambiar: ReceiptCartLine, precio: string) {
    setCartLines((lineas) =>
      lineas.map((l) =>
        l.kind === cambiar.kind && l.id === cambiar.id ? { ...l, precio } : l,
      ),
    );
  }

  function handleRemoveCartLine(quitar: ReceiptCartLine) {
    setCartLines((lineas) =>
      lineas.filter((l) => !(l.kind === quitar.kind && l.id === quitar.id)),
    );
  }

  function handleCancelRequest() {
    setCancelingReceipt(viewingReceipt);
    setViewingReceipt(null);
  }

  function handleConfirmCancel() {
    if (!cancelingReceipt) {
      return;
    }
    cancelReceipt.mutate(cancelingReceipt.id, {
      onSuccess: () => setCancelingReceipt(null),
    });
  }

  function handleConfirmCreate() {
    // El boton de crear solo se habilita con un cliente elegido
    if (!cliente) {
      return;
    }
    createReceipt.mutate(
      {
        terceroId: cliente.id,
        lineas: cartLines,
        condicion,
        fechaVencimiento,
      },
      {
        onSuccess: (creado) => {
          setCartLines([]);
          setIsCreateDialogOpen(false);
          setPrintingReceipt(creado);
        },
      },
    );
  }

  return (
    <Stack gap="6">
      <Heading size="xl">Recibos</Heading>

      <Button
        alignSelf="flex-start"
        colorPalette="brand"
        onClick={handleOpenCreateDialog}
      >
        Crear Recibo
      </Button>

      {receipts.isPending && (
        <Center py="8">
          <Spinner />
        </Center>
      )}

      {receipts.isError && (
        <Text color="fg.error">
          No pudimos cargar tus recibos. Intenta de nuevo.
        </Text>
      )}

      {receipts.data && receipts.data.length === 0 && (
        <Text color="fg.muted">No tienes recibos emitidos todavía.</Text>
      )}

      {receipts.data && receipts.data.length > 0 && (
        <>
          <DocumentFilters
            terceroFilter={
              // Activos e inactivos: se filtra por cualquier cliente que tenga recibos
              <ThirdPartyCombobox
                label="Filtrar por cliente"
                placeholder="Todos"
                tipo="cliente"
                selected={clienteFilter}
                onSelect={handleClienteFilterChange}
                onClear={() => handleClienteFilterChange(null)}
                clearLabel="Quitar el filtro por cliente"
              />
            }
            estadoOptions={STATUS_OPTIONS}
            desdeLabel="Emitido desde"
            hastaLabel="Emitido hasta"
            terceroId={clienteFilter ? String(clienteFilter.id) : ""}
            desde={desdeFilter}
            hasta={hastaFilter}
            condicion={condicionFilter}
            estado={estadoFilter}
            onDesdeChange={handleDesdeFilterChange}
            onHastaChange={handleHastaFilterChange}
            onCondicionChange={handleCondicionFilterChange}
            onEstadoChange={handleEstadoFilterChange}
            onClear={handleClearFilters}
          />
          {total === 0 ? (
            <Text color="fg.muted">Ningún recibo coincide con el filtro.</Text>
          ) : (
            <>
              <ReceiptTable
                receipts={pageReceipts}
                onView={setViewingReceipt}
              />
              <TablePagination
                itemsPerPageLabel="Recibos por página"
                count={total}
                page={currentPage}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={handlePageSizeChange}
              />
            </>
          )}
        </>
      )}

      {isCreateDialogOpen && (
        <CreateReceiptDialog
          sheets={fichasVendibles}
          taxes={taxes.data ?? []}
          cliente={cliente}
          onClienteChange={setCliente}
          condicion={condicion}
          onCondicionChange={setCondicion}
          fechaVencimiento={fechaVencimiento}
          onFechaVencimientoChange={setFechaVencimiento}
          lineas={cartLines}
          onAddLine={handleAddCartLine}
          onScanLine={handleScanCartLine}
          onPriceChange={handleCartPriceChange}
          onRemoveLine={handleRemoveCartLine}
          onConfirm={handleConfirmCreate}
          onClose={handleCloseCreateDialog}
          isSubmitting={createReceipt.isPending}
          errorMessage={getErrorMessage(
            createReceipt.isError,
            createReceipt.error,
          )}
        />
      )}

      {printingReceipt && (
        <PrintReceiptDialog
          receipt={printingReceipt}
          company={company.data}
          onClose={() => setPrintingReceipt(null)}
        />
      )}

      {viewingReceipt && (
        <ReceiptDetailDialog
          receipt={viewingReceipt}
          clienteNombre={viewingReceipt.cliente_nombre}
          company={company.data}
          onClose={() => setViewingReceipt(null)}
          onCancelRequest={handleCancelRequest}
        />
      )}

      {cancelingReceipt && (
        <Dialog.Root
          role="alertdialog"
          open
          onOpenChange={(details) => !details.open && setCancelingReceipt(null)}
        >
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>
                  Cancelar recibo {cancelingReceipt.numero}
                </Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Text>
                  ¿Seguro que quieres cancelar el recibo{" "}
                  {cancelingReceipt.numero}? El inventario que descontó vuelve a
                  su cantidad anterior y sus pagos, si tiene, quedan anulados.
                  Esta acción no se puede deshacer.
                </Text>
                {getErrorMessage(
                  cancelReceipt.isError,
                  cancelReceipt.error,
                ) && (
                  <Text color="fg.error" mt="2">
                    {getErrorMessage(
                      cancelReceipt.isError,
                      cancelReceipt.error,
                    )}
                  </Text>
                )}
              </Dialog.Body>
              <Dialog.Footer>
                <HStack>
                  <Button
                    variant="outline"
                    onClick={() => setCancelingReceipt(null)}
                  >
                    Cancelar
                  </Button>
                  <Button
                    colorPalette="red"
                    loading={cancelReceipt.isPending}
                    onClick={handleConfirmCancel}
                  >
                    Cancelar recibo
                  </Button>
                </HStack>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Dialog.Root>
      )}
    </Stack>
  );
}
