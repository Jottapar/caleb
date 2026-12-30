from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from app.core.database import SessionDep
from app.core.pagination import MAX_PAGE, Page
from app.core.security import auth
from app.modules.auth.dependencies import CurrentCompanyId
from app.modules.third_parties import service
from app.modules.third_parties.schemas import ThirdPartyCreate, ThirdPartyRead, ThirdPartyUpdate

router = APIRouter(
    prefix="/third-parties",
    tags=["third-parties"],
    dependencies=[Depends(auth.access_token_required)],
)


@router.post("", response_model=ThirdPartyRead, status_code=status.HTTP_201_CREATED)
def create_third_party(data: ThirdPartyCreate, session: SessionDep, empresa_id: CurrentCompanyId):
    return service.create_third_party(session, empresa_id, data)


@router.get("", response_model=Page[ThirdPartyRead])
def list_third_parties(
    session: SessionDep,
    empresa_id: CurrentCompanyId,
    # Las paginas van de 1 a MAX_PAGE: fuera de eso se rechazan con 422.
    page: Annotated[int, Query(ge=1, le=MAX_PAGE)],
    tipo: str,
    # Opcional: sin texto no se filtra por nombre.
    search: str = "",
    # Opcional: sin el salen activos e inactivos juntos.
    activo: bool | None = None,
    # Opcional: el documento exacto, para el «Buscar por documento» del recibo (historia 2r).
    documento: str = "",
):
    items, total = service.list_third_parties(
        session, empresa_id, page, tipo, search, activo, documento
    )
    return Page(items=items, total=total)


@router.get("/deleted", response_model=list[ThirdPartyRead])
def list_deleted_third_parties(session: SessionDep, empresa_id: CurrentCompanyId):
    return service.list_deleted_third_parties(session, empresa_id)


@router.patch("/{third_party_id}", response_model=ThirdPartyRead)
def update_third_party(
    third_party_id: int, data: ThirdPartyUpdate, session: SessionDep, empresa_id: CurrentCompanyId
):
    return service.update_third_party(session, third_party_id, data, empresa_id)


@router.delete("/{third_party_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_third_party(third_party_id: int, session: SessionDep, empresa_id: CurrentCompanyId):
    service.delete_third_party(session, third_party_id, empresa_id)


@router.post("/{third_party_id}/restore", response_model=ThirdPartyRead)
def restore_third_party(third_party_id: int, session: SessionDep, empresa_id: CurrentCompanyId):
    return service.restore_third_party(session, third_party_id, empresa_id)
