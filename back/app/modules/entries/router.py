from fastapi import APIRouter, Depends, status

from app.core.database import SessionDep
from app.core.security import auth
from app.modules.auth.dependencies import CurrentCompanyId
from app.modules.entries import service
from app.modules.entries.schemas import EntryCreate, EntryRead, EntryUpdate

router = APIRouter(
    prefix="/entries",
    tags=["entries"],
    dependencies=[Depends(auth.access_token_required)],
)


@router.post("", response_model=EntryRead, status_code=status.HTTP_201_CREATED)
def create_entry(data: EntryCreate, session: SessionDep, empresa_id: CurrentCompanyId):
    return service.create_entry(session, empresa_id, data)


@router.get("", response_model=list[EntryRead])
def list_entries(session: SessionDep, empresa_id: CurrentCompanyId):
    return service.list_entries(session, empresa_id)


@router.patch("/{entry_id}", response_model=EntryRead)
def update_entry(
    entry_id: int, data: EntryUpdate, session: SessionDep, empresa_id: CurrentCompanyId
):
    return service.update_entry(session, entry_id, empresa_id, data)


@router.delete("/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_entry(entry_id: int, session: SessionDep, empresa_id: CurrentCompanyId):
    service.delete_entry(session, entry_id, empresa_id)
