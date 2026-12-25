from fastapi import APIRouter, Depends, status

from app.core.database import SessionDep
from app.core.security import auth
from app.modules.auth.dependencies import CurrentCompanyId
from app.modules.expense_types import service
from app.modules.expense_types.schemas import ExpenseTypeCreate, ExpenseTypeRead

router = APIRouter(
    prefix="/expense-types",
    tags=["expense-types"],
    dependencies=[Depends(auth.access_token_required)],
)


@router.post("", response_model=ExpenseTypeRead, status_code=status.HTTP_201_CREATED)
def create_expense_type(data: ExpenseTypeCreate, session: SessionDep, empresa_id: CurrentCompanyId):
    return service.create_expense_type(session, empresa_id, data)


@router.get("", response_model=list[ExpenseTypeRead])
def list_expense_types(session: SessionDep, empresa_id: CurrentCompanyId):
    return service.list_expense_types(session, empresa_id)


@router.delete("/{expense_type_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_expense_type(expense_type_id: int, session: SessionDep, empresa_id: CurrentCompanyId):
    service.delete_expense_type(session, expense_type_id, empresa_id)
