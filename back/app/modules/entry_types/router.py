from fastapi import APIRouter, Depends, status

from app.core.database import SessionDep
from app.core.security import auth
from app.modules.auth.dependencies import CurrentCompanyId
from app.modules.entry_types import service
from app.modules.entry_types.schemas import EntryTypeCreate, EntryTypeRead

router = APIRouter(
    prefix="/entry-types",
    tags=["entry-types"],
    dependencies=[Depends(auth.access_token_required)],
)


@router.post("", response_model=EntryTypeRead, status_code=status.HTTP_201_CREATED)
def create_entry_type(data: EntryTypeCreate, session: SessionDep, empresa_id: CurrentCompanyId):
    return service.create_entry_type(session, empresa_id, data)


@router.get("", response_model=list[EntryTypeRead])
def list_entry_types(session: SessionDep, empresa_id: CurrentCompanyId):
    return service.list_entry_types(session, empresa_id)


@router.delete("/{entry_type_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_entry_type(entry_type_id: int, session: SessionDep, empresa_id: CurrentCompanyId):
    service.delete_entry_type(session, entry_type_id, empresa_id)
