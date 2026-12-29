from fastapi import APIRouter, Depends, Response, UploadFile, status

from app.core.database import SessionDep
from app.core.images import MAX_FILE_SIZE
from app.core.storage import StorageDep
from app.core.security import auth
from app.modules.auth.dependencies import CurrentCompanyId
from app.modules.expenses import service
from app.modules.expenses.schemas import (
    ExpenseCreate,
    ExpensePayableRead,
    ExpensePaymentCreate,
    ExpenseRead,
    ExpenseUpdate,
)

router = APIRouter(
    prefix="/expenses",
    tags=["expenses"],
    dependencies=[Depends(auth.access_token_required)],
)


@router.post("", response_model=ExpenseRead, status_code=status.HTTP_201_CREATED)
def create_expense(data: ExpenseCreate, session: SessionDep, empresa_id: CurrentCompanyId):
    return service.create_expense(session, empresa_id, data)


@router.get("", response_model=list[ExpenseRead])
def list_expenses(session: SessionDep, empresa_id: CurrentCompanyId):
    return service.list_expenses(session, empresa_id)


@router.get("/accounts-payable", response_model=list[ExpensePayableRead])
def list_accounts_payable(session: SessionDep, empresa_id: CurrentCompanyId):
    return service.list_accounts_payable(session, empresa_id)


@router.post(
    "/{expense_id}/payments",
    response_model=ExpensePayableRead,
    status_code=status.HTTP_201_CREATED,
)
def register_expense_payment(
    expense_id: int, data: ExpensePaymentCreate, session: SessionDep, empresa_id: CurrentCompanyId
):
    return service.register_payment(session, expense_id, empresa_id, data)


@router.post("/{expense_id}/payments/{payment_id}/cancel", response_model=ExpensePayableRead)
def cancel_expense_payment(
    expense_id: int, payment_id: int, session: SessionDep, empresa_id: CurrentCompanyId
):
    return service.cancel_payment(session, expense_id, payment_id, empresa_id)


@router.patch("/{expense_id}", response_model=ExpenseRead)
def update_expense(
    expense_id: int, data: ExpenseUpdate, session: SessionDep, empresa_id: CurrentCompanyId
):
    return service.update_expense(session, expense_id, empresa_id, data)


@router.delete("/{expense_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_expense(expense_id: int, session: SessionDep, empresa_id: CurrentCompanyId):
    service.delete_expense(session, expense_id, empresa_id)


@router.put("/{expense_id}/document", status_code=status.HTTP_204_NO_CONTENT)
def upload_expense_document(
    expense_id: int,
    file: UploadFile,
    session: SessionDep,
    storage: StorageDep,
    empresa_id: CurrentCompanyId,
):
    # Se lee con tope (el maximo + 1 byte): nunca se carga en memoria mas que eso
    contenido = file.file.read(MAX_FILE_SIZE + 1)
    service.save_document(session, storage, expense_id, empresa_id, contenido, file.content_type)


@router.get("/{expense_id}/document")
def get_expense_document(
    expense_id: int, session: SessionDep, storage: StorageDep, empresa_id: CurrentCompanyId
):
    contenido, media_type = service.read_document(session, storage, expense_id, empresa_id)
    return Response(content=contenido, media_type=media_type)


@router.delete("/{expense_id}/document", status_code=status.HTTP_204_NO_CONTENT)
def remove_expense_document(
    expense_id: int, session: SessionDep, storage: StorageDep, empresa_id: CurrentCompanyId
):
    service.remove_document(session, storage, expense_id, empresa_id)
