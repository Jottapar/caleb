from fastapi import APIRouter, Depends, status

from app.core.database import SessionDep
from app.core.security import auth
from app.modules.auth.dependencies import CurrentCompanyId
from app.modules.receipts import service
from app.modules.receipts.schemas import DueDateUpdate, PaymentCreate, ReceiptCreate, ReceiptRead

router = APIRouter(
    prefix="/receipts",
    tags=["receipts"],
    dependencies=[Depends(auth.access_token_required)],
)


@router.post("", response_model=ReceiptRead, status_code=status.HTTP_201_CREATED)
def create_receipt(data: ReceiptCreate, session: SessionDep, empresa_id: CurrentCompanyId):
    return service.create_receipt(
        session,
        empresa_id=empresa_id,
        tercero_id=data.tercero_id,
        lineas=data.lineas,
        lineas_fichas=data.lineas_fichas,
        condicion=data.condicion,
        fecha_vencimiento=data.fecha_vencimiento,
        notas=data.notas,
    )


@router.get("", response_model=list[ReceiptRead])
def list_receipts(session: SessionDep, empresa_id: CurrentCompanyId):
    return service.list_receipts(session, empresa_id)


@router.get("/accounts-receivable", response_model=list[ReceiptRead])
def list_accounts_receivable(session: SessionDep, empresa_id: CurrentCompanyId):
    return service.list_accounts_receivable(session, empresa_id)


@router.get("/{receipt_id}", response_model=ReceiptRead)
def get_receipt(receipt_id: int, session: SessionDep, empresa_id: CurrentCompanyId):
    return service.get_by_id(session, receipt_id, empresa_id)


@router.post("/{receipt_id}/cancel", response_model=ReceiptRead)
def cancel_receipt(receipt_id: int, session: SessionDep, empresa_id: CurrentCompanyId):
    return service.cancel_receipt(session, receipt_id, empresa_id)


@router.post(
    "/{receipt_id}/payments", response_model=ReceiptRead, status_code=status.HTTP_201_CREATED
)
def register_payment(
    receipt_id: int, data: PaymentCreate, session: SessionDep, empresa_id: CurrentCompanyId
):
    return service.register_payment(
        session,
        receipt_id,
        empresa_id,
        monto=data.monto,
        nota=data.nota,
        medio=data.medio,
        numero_cuenta=data.numero_cuenta,
        referencia=data.referencia,
    )


@router.patch("/{receipt_id}/due-date", response_model=ReceiptRead)
def change_due_date(
    receipt_id: int, data: DueDateUpdate, session: SessionDep, empresa_id: CurrentCompanyId
):
    return service.change_due_date(
        session, receipt_id, empresa_id, fecha_vencimiento=data.fecha_vencimiento
    )
