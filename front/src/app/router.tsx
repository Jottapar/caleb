import { Button, Link, Menu, Portal } from "@chakra-ui/react";
import { LuChevronDown } from "react-icons/lu";
import { createBrowserRouter, Link as RouterLink } from "react-router-dom";

import { CompanyName, LoginPage, LogoutButton, RequireAuth } from "../modules/auth";
import { CompanyPage } from "../modules/company";
import { EntriesPage } from "../modules/entries";
import { EntryTypesPage } from "../modules/entryTypes";
import { ExpenseTypesPage } from "../modules/expenseTypes";
import { ExpensesPage } from "../modules/expenses";
import { HomePage } from "../modules/home";
import { ItemsPage } from "../modules/items";
import { AccountsPayablePage, PurchaseInvoicesPage } from "../modules/purchaseInvoices";
import { AccountsReceivablePage, ReceiptsPage } from "../modules/receipts";
import { ThirdPartiesPage } from "../modules/thirdParties";
import { UsersPage } from "../modules/users";
import { ErrorPage } from "../shared/components/ErrorPage";
import { Layout } from "../shared/components/Layout";

// A medida que se agreguen modulos (Recibos, Inventario, ...) sus links se
// suman aqui, no en Layout.
const nav = (
  <>
    <Link asChild color="white" fontWeight="medium" px="2" py="1" borderRadius="md" bg="whiteAlpha.100">
      <RouterLink to="/">Inicio</RouterLink>
    </Link>
    <Link asChild color="white" fontWeight="medium" px="2" py="1" borderRadius="md" bg="whiteAlpha.100">
      <RouterLink to="/clientes">Clientes</RouterLink>
    </Link>
    <Link asChild color="white" fontWeight="medium" px="2" py="1" borderRadius="md" bg="whiteAlpha.100">
      <RouterLink to="/proveedores">Proveedores</RouterLink>
    </Link>
    <Link asChild color="white" fontWeight="medium" px="2" py="1" borderRadius="md" bg="whiteAlpha.100">
      <RouterLink to="/acreedores">Acreedores</RouterLink>
    </Link>
    <Link asChild color="white" fontWeight="medium" px="2" py="1" borderRadius="md" bg="whiteAlpha.100">
      <RouterLink to="/productos">Productos</RouterLink>
    </Link>
    <Link asChild color="white" fontWeight="medium" px="2" py="1" borderRadius="md" bg="whiteAlpha.100">
      <RouterLink to="/insumos">Insumos</RouterLink>
    </Link>
    <Link asChild color="white" fontWeight="medium" px="2" py="1" borderRadius="md" bg="whiteAlpha.100">
      <RouterLink to="/recibos">Recibos</RouterLink>
    </Link>
    <Link asChild color="white" fontWeight="medium" px="2" py="1" borderRadius="md" bg="whiteAlpha.100">
      <RouterLink to="/cuentas-por-cobrar">Cuentas por cobrar</RouterLink>
    </Link>
    <Link asChild color="white" fontWeight="medium" px="2" py="1" borderRadius="md" bg="whiteAlpha.100">
      <RouterLink to="/compras">Compras</RouterLink>
    </Link>
    <Link asChild color="white" fontWeight="medium" px="2" py="1" borderRadius="md" bg="whiteAlpha.100">
      <RouterLink to="/cuentas-por-pagar">Cuentas por pagar</RouterLink>
    </Link>
    <Link asChild color="white" fontWeight="medium" px="2" py="1" borderRadius="md" bg="whiteAlpha.100">
      <RouterLink to="/gastos">Gastos</RouterLink>
    </Link>
    <Link asChild color="white" fontWeight="medium" px="2" py="1" borderRadius="md" bg="whiteAlpha.100">
      <RouterLink to="/entradas">Entradas</RouterLink>
    </Link>
    <Link asChild color="white" fontWeight="medium" px="2" py="1" borderRadius="md" bg="whiteAlpha.100">
      <RouterLink to="/tipos-de-gasto">Tipos de gasto</RouterLink>
    </Link>
    <Link asChild color="white" fontWeight="medium" px="2" py="1" borderRadius="md" bg="whiteAlpha.100">
      <RouterLink to="/tipos-de-entrada">Tipos de entrada</RouterLink>
    </Link>
    {/* Empresa es un submenú: sus datos y sus usuarios son dos páginas distintas. */}
    <Menu.Root>
      <Menu.Trigger asChild>
        <Button
          variant="plain"
          h="auto"
          color="white"
          fontWeight="medium"
          px="2"
          py="1"
          borderRadius="md"
          bg="whiteAlpha.100"
          _hover={{ bg: "whiteAlpha.200" }}
        >
          Empresa
          <LuChevronDown />
        </Button>
      </Menu.Trigger>
      <Portal>
        <Menu.Positioner>
          <Menu.Content>
            <Menu.Item value="datos" asChild>
              <RouterLink to="/empresa">Datos</RouterLink>
            </Menu.Item>
            <Menu.Item value="usuarios" asChild>
              <RouterLink to="/empresa/usuarios">Usuarios</RouterLink>
            </Menu.Item>
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.Root>
  </>
);

export const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  {
    path: "/",
    element: (
      <RequireAuth>
        <Layout subtitle={<CompanyName />} nav={nav} headerActions={<LogoutButton />} />
      </RequireAuth>
    ),
    errorElement: <ErrorPage />,
    children: [
      { index: true, element: <HomePage /> },
      // La misma pagina tres veces; el tipo decide que muestra y que crea. El key distinto hace
      // que al pasar de una a otra arranque de cero, sin arrastrar errores ni filtros de la otra.
      { path: "clientes", element: <ThirdPartiesPage key="cliente" tipo="cliente" /> },
      { path: "proveedores", element: <ThirdPartiesPage key="proveedor" tipo="proveedor" /> },
      { path: "acreedores", element: <ThirdPartiesPage key="acreedor" tipo="acreedor" /> },
      // También la misma página dos veces. El key distinto hace que al pasar de una a otra
      // arranque de cero (búsqueda, página, carrito) en vez de arrastrar lo de la anterior.
      { path: "productos", element: <ItemsPage key="products" kind="products" /> },
      { path: "insumos", element: <ItemsPage key="supplies" kind="supplies" /> },
      { path: "recibos", element: <ReceiptsPage /> },
      { path: "cuentas-por-cobrar", element: <AccountsReceivablePage /> },
      { path: "compras", element: <PurchaseInvoicesPage /> },
      { path: "cuentas-por-pagar", element: <AccountsPayablePage /> },
      { path: "gastos", element: <ExpensesPage /> },
      { path: "tipos-de-gasto", element: <ExpenseTypesPage /> },
      { path: "entradas", element: <EntriesPage /> },
      { path: "tipos-de-entrada", element: <EntryTypesPage /> },
      { path: "empresa", element: <CompanyPage /> },
      { path: "empresa/usuarios", element: <UsersPage /> },
    ],
  },
]);
