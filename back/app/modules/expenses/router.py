from fastapi import APIRouter, Depends, status

from app.core.database import SessionDep
from app.core.security import auth
from app.modules.auth.dependencies import CurrentCompanyId
from app.modules.expenses import service
from app.modules.expenses.schemas import ExpenseCreate, ExpenseRead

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
