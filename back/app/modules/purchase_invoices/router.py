from fastapi import APIRouter, Depends, status

from app.core.database import SessionDep
from app.core.security import auth
from app.modules.auth.dependencies import CurrentCompanyId
from app.modules.purchase_invoices import service
from app.modules.purchase_invoices.schemas import (
    PurchaseInvoiceCreate,
    PurchaseInvoiceRead,
    PurchaseInvoiceUpdate,
    PurchasePaymentCreate,
)

router = APIRouter(
    prefix="/purchase-invoices",
    tags=["purchase-invoices"],
    dependencies=[Depends(auth.access_token_required)],
)


@router.post("", response_model=PurchaseInvoiceRead, status_code=status.HTTP_201_CREATED)
def create_purchase_invoice(
    data: PurchaseInvoiceCreate, session: SessionDep, empresa_id: CurrentCompanyId
):
    return service.create_purchase_invoice(session, empresa_id, data)


@router.get("", response_model=list[PurchaseInvoiceRead])
def list_purchase_invoices(session: SessionDep, empresa_id: CurrentCompanyId):
    return service.list_purchase_invoices(session, empresa_id)


@router.get("/accounts-payable", response_model=list[PurchaseInvoiceRead])
def list_accounts_payable(session: SessionDep, empresa_id: CurrentCompanyId):
    return service.list_accounts_payable(session, empresa_id)


@router.patch("/{purchase_invoice_id}", response_model=PurchaseInvoiceRead)
def update_purchase_invoice(
    purchase_invoice_id: int,
    data: PurchaseInvoiceUpdate,
    session: SessionDep,
    empresa_id: CurrentCompanyId,
):
    return service.update_purchase_invoice(session, purchase_invoice_id, empresa_id, data)


@router.post("/{purchase_invoice_id}/cancel", response_model=PurchaseInvoiceRead)
def cancel_purchase_invoice(
    purchase_invoice_id: int, session: SessionDep, empresa_id: CurrentCompanyId
):
    return service.cancel_purchase_invoice(session, purchase_invoice_id, empresa_id)


@router.delete("/{purchase_invoice_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_purchase_invoice(
    purchase_invoice_id: int, session: SessionDep, empresa_id: CurrentCompanyId
):
    service.delete_purchase_invoice(session, purchase_invoice_id, empresa_id)


@router.post(
    "/{purchase_invoice_id}/payments",
    response_model=PurchaseInvoiceRead,
    status_code=status.HTTP_201_CREATED,
)
def register_payment(
    purchase_invoice_id: int,
    data: PurchasePaymentCreate,
    session: SessionDep,
    empresa_id: CurrentCompanyId,
):
    return service.register_payment(session, purchase_invoice_id, empresa_id, data)


@router.post(
    "/{purchase_invoice_id}/payments/{payment_id}/cancel", response_model=PurchaseInvoiceRead
)
def cancel_purchase_payment(
    purchase_invoice_id: int, payment_id: int, session: SessionDep, empresa_id: CurrentCompanyId
):
    return service.cancel_payment(session, purchase_invoice_id, payment_id, empresa_id)
