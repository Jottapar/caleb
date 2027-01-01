from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, UploadFile, status

from app.core.database import SessionDep
from app.core.images import MAX_FILE_SIZE
from app.core.pagination import MAX_PAGE, Page
from app.core.security import auth
from app.core.storage import StorageDep
from app.modules.auth.dependencies import CurrentCompanyId
from app.modules.technical_sheets import service
from app.modules.technical_sheets.schemas import (
    TechnicalSheetActiveUpdate,
    TechnicalSheetCreate,
    TechnicalSheetRead,
    TechnicalSheetUpdate,
)

router = APIRouter(
    prefix="/technical-sheets",
    tags=["technical-sheets"],
    dependencies=[Depends(auth.access_token_required)],
)


@router.post("", response_model=TechnicalSheetRead, status_code=status.HTTP_201_CREATED)
def create_technical_sheet(
    data: TechnicalSheetCreate, session: SessionDep, empresa_id: CurrentCompanyId
):
    return service.create_technical_sheet(session, empresa_id, data)


@router.get("", response_model=Page[TechnicalSheetRead])
def list_technical_sheets(
    session: SessionDep,
    empresa_id: CurrentCompanyId,
    # Las paginas van de 1 a MAX_PAGE: fuera de eso se rechazan con 422.
    page: Annotated[int, Query(ge=1, le=MAX_PAGE)],
    # Opcional: sin texto no se filtra por nombre.
    search: str = "",
    # Opcional: sin el salen activas e inactivas juntas.
    activo: bool | None = None,
):
    sheets, total = service.list_technical_sheets(session, empresa_id, page, search, activo)
    return Page(items=sheets, total=total)


@router.get("/deleted", response_model=list[TechnicalSheetRead])
def list_deleted_technical_sheets(session: SessionDep, empresa_id: CurrentCompanyId):
    return service.list_deleted_technical_sheets(session, empresa_id)


@router.post("/{sheet_id}/restore", response_model=TechnicalSheetRead)
def restore_technical_sheet(sheet_id: int, session: SessionDep, empresa_id: CurrentCompanyId):
    return service.restore_technical_sheet(session, sheet_id, empresa_id)


@router.put("/{sheet_id}", response_model=TechnicalSheetRead)
def update_technical_sheet(
    sheet_id: int,
    data: TechnicalSheetUpdate,
    session: SessionDep,
    empresa_id: CurrentCompanyId,
):
    return service.update_technical_sheet(session, sheet_id, empresa_id, data)


@router.patch("/{sheet_id}", response_model=TechnicalSheetRead)
def set_technical_sheet_active(
    sheet_id: int,
    data: TechnicalSheetActiveUpdate,
    session: SessionDep,
    empresa_id: CurrentCompanyId,
):
    return service.set_active(session, sheet_id, empresa_id, data.activo)


@router.delete("/{sheet_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_technical_sheet(sheet_id: int, session: SessionDep, empresa_id: CurrentCompanyId):
    service.delete_technical_sheet(session, sheet_id, empresa_id)


@router.put("/{sheet_id}/image", status_code=status.HTTP_204_NO_CONTENT)
def upload_sheet_image(
    sheet_id: int,
    file: UploadFile,
    session: SessionDep,
    storage: StorageDep,
    empresa_id: CurrentCompanyId,
):
    # Se lee con tope (el maximo + 1 byte), como el logo: nunca se carga en memoria mas que eso.
    contenido = file.file.read(MAX_FILE_SIZE + 1)
    service.save_image(session, storage, sheet_id, empresa_id, contenido, file.content_type)


@router.get("/{sheet_id}/image")
def get_sheet_image(
    sheet_id: int, session: SessionDep, storage: StorageDep, empresa_id: CurrentCompanyId
):
    contenido, media_type = service.read_image(session, storage, sheet_id, empresa_id)
    return Response(content=contenido, media_type=media_type)


@router.delete("/{sheet_id}/image", status_code=status.HTTP_204_NO_CONTENT)
def remove_sheet_image(
    sheet_id: int, session: SessionDep, storage: StorageDep, empresa_id: CurrentCompanyId
):
    service.remove_image(session, storage, sheet_id, empresa_id)
