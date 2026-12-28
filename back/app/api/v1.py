from fastapi import APIRouter

from app.modules.auth.router import router as auth_router
from app.modules.banks.router import router as banks_router
from app.modules.companies.router import router as companies_router
from app.modules.entries.router import router as entries_router
from app.modules.entry_types.router import router as entry_types_router
from app.modules.expense_types.router import router as expense_types_router
from app.modules.expenses.router import router as expenses_router
from app.modules.health.router import router as health_router
from app.modules.items.router import router as items_router
from app.modules.purchase_invoices.router import router as purchase_invoices_router
from app.modules.receipts.router import router as receipts_router
from app.modules.services.router import router as services_router
from app.modules.taxes.router import router as taxes_router
from app.modules.technical_sheets.router import router as technical_sheets_router
from app.modules.third_parties.router import router as third_parties_router
from app.modules.users.router import router as users_router

# Unico lugar donde se arma la version 1 de la API. Cada modulo nuevo
# se incluye aqui y en ningun otro sitio.
router = APIRouter(prefix="/api/v1")

router.include_router(health_router)
router.include_router(auth_router)
router.include_router(third_parties_router)
router.include_router(banks_router)
router.include_router(items_router)
router.include_router(services_router)
router.include_router(technical_sheets_router)
router.include_router(taxes_router)
router.include_router(receipts_router)
router.include_router(purchase_invoices_router)
router.include_router(companies_router)
router.include_router(users_router)
router.include_router(expense_types_router)
router.include_router(expenses_router)
router.include_router(entry_types_router)
router.include_router(entries_router)
