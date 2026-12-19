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
import { TablePagination } from "../../../shared/components/ui/TablePagination";
import { backendMessage } from "../../../shared/lib/backendMessage";
import { useItems } from "../../items/hooks/useItems";
import { useThirdParties } from "../../thirdParties";
import { CreatePurchaseInvoiceDialog } from "../components/CreatePurchaseInvoiceDialog";
import { PurchaseInvoiceDetailDialog } from "../components/PurchaseInvoiceDetailDialog";
import { EditPurchaseInvoiceDialog } from "../components/EditPurchaseInvoiceDialog";
import { PurchaseInvoiceTable } from "../components/PurchaseInvoiceTable";
import { useCancelPurchaseInvoice } from "../hooks/useCancelPurchaseInvoice";
import { useDeletePurchaseInvoice } from "../hooks/useDeletePurchaseInvoice";
import { useUpdatePurchaseInvoice } from "../hooks/useUpdatePurchaseInvoice";
import { useCreatePurchaseInvoice } from "../hooks/useCreatePurchaseInvoice";
import { usePurchaseInvoices } from "../hooks/usePurchaseInvoices";
import type {
  PurchaseInvoice,
  PurchaseInvoiceCreate,
  PurchaseInvoiceUpdate,
} from "../types";

const GENERIC_CREATE_ERROR =
  "No se pudo registrar la compra. Intenta de nuevo.";
const GENERIC_CANCEL_ERROR = "No se pudo cancelar la compra. Intenta de nuevo.";
const GENERIC_EDIT_ERROR = "No se pudo guardar la compra. Intenta de nuevo.";
const GENERIC_DELETE_ERROR = "No se pudo eliminar la compra. Intenta de nuevo.";

// "todas" no es un estado: es la ausencia de filtro.
type StatusFilter = "todas" | "emitido" | "anulado";

const STATUS_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: "todas", label: "Todas" },
  { value: "emitido", label: "Activas" },
  { value: "anulado", label: "Canceladas" },
];

type PurchaseInvoiceFilterValues = {
  terceroId: string; // "" = todos los proveedores
  desde: string; // "" = sin límite
  hasta: string;
  condicion: ConditionFilter;
  estado: StatusFilter;
};

// Filtra por proveedor, condición, estado y fecha (desde y hasta, ambas inclusivas).
// Las fechas son texto "AAAA-MM-DD", así que comparar el texto es comparar las fechas.
// No reordena: las compras ya llegan del backend con la más reciente primero.
function filterPurchaseInvoices(
  compras: PurchaseInvoice[],
  filters: PurchaseInvoiceFilterValues,
) {
  const { terceroId, desde, hasta, condicion, estado } = filters;
  return compras.filter(
    (compra) =>
      (!terceroId || compra.tercero_id === Number(terceroId)) &&
      (condicion === "todas" || compra.condicion === condicion) &&
      (estado === "todas" || compra.estado === estado) &&
      (!desde || compra.fecha >= desde) &&
      (!hasta || compra.fecha <= hasta),
  );
}

export function PurchaseInvoicesPage() {
  const purchaseInvoices = usePurchaseInvoices();
  const thirdParties = useThirdParties();
  const items = useItems();
  const createPurchaseInvoice = useCreatePurchaseInvoice();
  const cancelPurchaseInvoice = useCancelPurchaseInvoice();
  const updatePurchaseInvoice = useUpdatePurchaseInvoice();
  const deletePurchaseInvoice = useDeletePurchaseInvoice();
  const [creating, setCreating] = useState(false);
  // El número de la última compra registrada, para avisar que quedó guardada ("" = sin aviso).
  // Mientras no exista la lista de compras (historia 8b), este aviso es lo único que la confirma.
  const [registrada, setRegistrada] = useState("");
  // La compra cuyo detalle está abierto (null = ninguno)
  const [viewing, setViewing] = useState<PurchaseInvoice | null>(null);
  // La compra cuyo encabezado se está editando, encima de su detalle (null = ninguna)
  const [editing, setEditing] = useState<PurchaseInvoice | null>(null);
  // La compra que se está por cancelar: la confirmación está abierta (null = cerrada)
  const [canceling, setCanceling] = useState<PurchaseInvoice | null>(null);
  // La compra cancelada que se está por eliminar: la confirmación está abierta (null = cerrada)
  const [deleting, setDeleting] = useState<PurchaseInvoice | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [proveedorFilter, setProveedorFilter] = useState("");
  const [desdeFilter, setDesdeFilter] = useState("");
  const [hastaFilter, setHastaFilter] = useState("");
  const [condicionFilter, setCondicionFilter] =
    useState<ConditionFilter>("todas");
  const [estadoFilter, setEstadoFilter] = useState<StatusFilter>("todas");

  const todasLasCompras = purchaseInvoices.data ?? [];
  // Primero se filtra y después se pagina: la página se corta del resultado filtrado.
  const compras = filterPurchaseInvoices(todasLasCompras, {
    terceroId: proveedorFilter,
    desde: desdeFilter,
    hasta: hastaFilter,
    condicion: condicionFilter,
    estado: estadoFilter,
  });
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

  // Con otro filtro los resultados son otros: se empieza desde la primera página.
  function handleProveedorFilterChange(terceroId: string) {
    setProveedorFilter(terceroId);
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
    setProveedorFilter("");
    setDesdeFilter("");
    setHastaFilter("");
    setCondicionFilter("todas");
    setEstadoFilter("todas");
    setPage(1);
  }

  const proveedores = (thirdParties.data ?? []).filter(
    (tercero) => tercero.tipo === "proveedor",
  );
  // Para registrar solo sirven los activos; para filtrar, también los inactivos
  const suppliers = proveedores.filter((tercero) => tercero.activo);
  // Al editar (historia 8d): los activos y el que ya tiene la compra, aunque hoy esté inactivo o
  // eliminado; se puede mantener (decisión del 2026-12-18). Su nombre es el que trae la compra.
  const editSuppliers =
    editing && !suppliers.some((supplier) => supplier.id === editing.tercero_id)
      ? [...suppliers, { id: editing.tercero_id, nombre: editing.proveedor_nombre }]
      : suppliers;
  // Se compran productos e insumos por igual: solo cuenta que estén activos
  const activeItems = (items.data ?? []).filter((item) => item.activo);

  function handleOpen() {
    createPurchaseInvoice.reset();
    setCreating(true);
  }

  // Como en recibos: el detalle se cierra y se abre la confirmación
  function handleCancelRequest() {
    cancelPurchaseInvoice.reset();
    setCanceling(viewing);
    setViewing(null);
  }

  function handleEditRequest() {
    updatePurchaseInvoice.reset();
    setEditing(viewing);
  }

  // Guardada, se cierra el formulario y el detalle muestra la compra como quedó
  function handleSaveEdit(data: PurchaseInvoiceUpdate) {
    if (!editing) {
      return;
    }
    updatePurchaseInvoice.mutate(
      { id: editing.id, data },
      {
        onSuccess: (compra) => {
          setEditing(null);
          setViewing(compra);
        },
      },
    );
  }

  // Como al cancelar: el detalle se cierra y queda abierta solo la confirmación
  function handleDeleteRequest() {
    deletePurchaseInvoice.reset();
    setDeleting(viewing);
    setViewing(null);
  }

  function handleConfirmDelete() {
    if (!deleting) {
      return;
    }
    deletePurchaseInvoice.mutate(deleting.id, {
      onSuccess: () => setDeleting(null),
    });
  }

  function handleConfirmCancel() {
    if (!canceling) {
      return;
    }
    cancelPurchaseInvoice.mutate(canceling.id, {
      onSuccess: () => setCanceling(null),
    });
  }

  function handleConfirm(data: PurchaseInvoiceCreate) {
    createPurchaseInvoice.mutate(data, {
      onSuccess: (compra) => {
        setCreating(false);
        setRegistrada(compra.numero_documento);
      },
    });
  }

  const cancelErrorMessage = cancelPurchaseInvoice.isError
    ? (backendMessage(cancelPurchaseInvoice.error) ?? GENERIC_CANCEL_ERROR)
    : null;

  const deleteErrorMessage = deletePurchaseInvoice.isError
    ? (backendMessage(deletePurchaseInvoice.error) ?? GENERIC_DELETE_ERROR)
    : null;

  const editErrorMessage = updatePurchaseInvoice.isError
    ? (backendMessage(updatePurchaseInvoice.error) ?? GENERIC_EDIT_ERROR)
    : null;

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
      {purchaseInvoices.data && todasLasCompras.length === 0 && (
        <Text color="fg.muted">No tienes compras registradas</Text>
      )}
      {todasLasCompras.length > 0 && (
        <>
          <DocumentFilters
            terceroLabel="Filtrar por proveedor"
            terceros={proveedores}
            estadoOptions={STATUS_OPTIONS}
            desdeLabel="Fecha desde"
            hastaLabel="Fecha hasta"
            terceroId={proveedorFilter}
            desde={desdeFilter}
            hasta={hastaFilter}
            condicion={condicionFilter}
            estado={estadoFilter}
            onTerceroChange={handleProveedorFilterChange}
            onDesdeChange={handleDesdeFilterChange}
            onHastaChange={handleHastaFilterChange}
            onCondicionChange={handleCondicionFilterChange}
            onEstadoChange={handleEstadoFilterChange}
            onClear={handleClearFilters}
          />
          {compras.length === 0 ? (
            <Text color="fg.muted">Ninguna compra coincide con el filtro</Text>
          ) : (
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
        </>
      )}
      {viewing && (
        <PurchaseInvoiceDetailDialog
          purchaseInvoice={viewing}
          onClose={() => setViewing(null)}
          onCancelRequest={handleCancelRequest}
          onEditRequest={handleEditRequest}
          onDeleteRequest={handleDeleteRequest}
        />
      )}
      {editing && (
        <EditPurchaseInvoiceDialog
          purchaseInvoice={editing}
          suppliers={editSuppliers}
          items={activeItems}
          onSave={handleSaveEdit}
          onClose={() => setEditing(null)}
          isSubmitting={updatePurchaseInvoice.isPending}
          errorMessage={editErrorMessage}
        />
      )}
      {canceling && (
        <Dialog.Root
          role="alertdialog"
          open
          onOpenChange={(details) => !details.open && setCanceling(null)}
        >
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>
                  Cancelar compra {canceling.numero_documento}
                </Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Text>
                  ¿Seguro que quieres cancelar la compra{" "}
                  {canceling.numero_documento}? Lo que entró al inventario se
                  descuenta y su pago, si tiene, queda anulado. Esta acción no
                  se puede deshacer.
                </Text>
                {/* Si el backend la rechaza (por ejemplo, ya se usó lo que entró), la confirmación
                    queda abierta con el motivo a la vista */}
                {cancelErrorMessage && (
                  <Text color="fg.error" mt="2">
                    {cancelErrorMessage}
                  </Text>
                )}
              </Dialog.Body>
              <Dialog.Footer>
                <HStack>
                  <Button variant="outline" onClick={() => setCanceling(null)}>
                    Cancelar
                  </Button>
                  <Button
                    colorPalette="red"
                    loading={cancelPurchaseInvoice.isPending}
                    onClick={handleConfirmCancel}
                  >
                    Cancelar compra
                  </Button>
                </HStack>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Dialog.Root>
      )}
      {deleting && (
        <Dialog.Root
          role="alertdialog"
          open
          onOpenChange={(details) => !details.open && setDeleting(null)}
        >
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>Eliminar compra {deleting.numero_documento}</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <Text>
                  ¿Seguro que quieres eliminar la compra {deleting.numero_documento}? Se oculta de
                  la lista y no se puede restaurar. Lo que entró y su pago ya se devolvieron al
                  cancelarla.
                </Text>
                {/* Si el backend la rechaza, la confirmación queda abierta con el motivo a la vista */}
                {deleteErrorMessage && (
                  <Text color="fg.error" mt="2">
                    {deleteErrorMessage}
                  </Text>
                )}
              </Dialog.Body>
              <Dialog.Footer>
                <HStack>
                  <Button variant="outline" onClick={() => setDeleting(null)}>
                    Cancelar
                  </Button>
                  <Button
                    colorPalette="red"
                    loading={deletePurchaseInvoice.isPending}
                    onClick={handleConfirmDelete}
                  >
                    Eliminar compra
                  </Button>
                </HStack>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Dialog.Root>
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
