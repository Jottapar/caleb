"""Registro de modelos.

Alembic y los tests importan este modulo para que SQLModel.metadata conozca
todas las tablas del proyecto. Cada modelo nuevo se importa aqui; si no,
`alembic revision --autogenerate` no lo detecta y la migracion sale vacia.
"""

from app.modules.banks.models import Bank  # noqa: F401
from app.modules.companies.models import Company  # noqa: F401
from app.modules.entries.models import Entry  # noqa: F401
from app.modules.entry_types.models import EntryType  # noqa: F401
from app.modules.expense_types.models import ExpenseType  # noqa: F401
from app.modules.expenses.models import Expense, ExpensePayment  # noqa: F401
from app.modules.items.models import InventoryMovement, Item  # noqa: F401
from app.modules.purchase_invoices.models import (  # noqa: F401
    AccountPayablePayment,
    PurchaseInvoice,
    PurchaseInvoiceItem,
)
from app.modules.receipts.models import (  # noqa: F401
    AccountReceivablePayment,
    Receipt,
    ReceiptItemLine,
)
from app.modules.services.models import Service  # noqa: F401
from app.modules.taxes.models import Tax  # noqa: F401
from app.modules.technical_sheets.models import (  # noqa: F401
    TechnicalSheet,
    TechnicalSheetChildLine,
    TechnicalSheetItemLine,
    TechnicalSheetServiceLine,
)
from app.modules.third_parties.models import ThirdParty, ThirdPartyBankAccount  # noqa: F401
from app.modules.users.models import User, UserCompany  # noqa: F401
