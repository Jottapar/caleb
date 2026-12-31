from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, UploadFile, status

from app.core.database import SessionDep
from app.core.images import MAX_FILE_SIZE
from app.core.pagination import MAX_PAGE, Page
from app.core.security import auth
from app.core.storage import StorageDep
from app.modules.auth.dependencies import CurrentCompanyId
from app.modules.items import service
from app.modules.items.schemas import (
    BulkStockMovementCreate,
    ItemCreate,
    ItemRead,
    ItemUpdate,
    StockMovementCreate,
)

router = APIRouter(
    prefix="/items",
    tags=["items"],
    dependencies=[Depends(auth.access_token_required)],
)


@router.post("", response_model=ItemRead, status_code=status.HTTP_201_CREATED)
def create_item(data: ItemCreate, session: SessionDep, empresa_id: CurrentCompanyId):
    return service.create_item(session, empresa_id=empresa_id, **data.model_dump())


@router.get("", response_model=Page[ItemRead])
def list_items(
    session: SessionDep,
    empresa_id: CurrentCompanyId,
    # Las paginas van de 1 a MAX_PAGE: fuera de eso se rechazan con 422.
    page: Annotated[int, Query(ge=1, le=MAX_PAGE)],
    # "productos" (los que se venden), "insumos" (los que son insumo) o "todos" (la compra)
    pantalla: str,
    # Opcional: sin texto no se filtra por nombre.
    search: str = "",
    # Opcional: sin el salen activos e inactivos juntos.
    activo: bool | None = None,
    # Opcionales, para escanear (historia 3ab): exactos y sin los espacios de los extremos
    codigo: str = "",  # el de Caleb o el del fabricante (recibo)
    codigo_fabricante: str = "",  # solo el del fabricante (compra)
    codigo_fabricante_vacio: bool = False,  # los que no lo tienen (asignar un codigo)
    # Opcional: el nombre que se escribe al crear, para avisar de los parecidos (historia 3ac)
    parecido: str = "",
):
    items, total = service.list_items(
        session,
        empresa_id,
        page,
        pantalla,
        search,
        activo,
        codigo,
        codigo_fabricante,
        codigo_fabricante_vacio,
        parecido,
    )
    return Page(items=items, total=total)


@router.get("/deleted", response_model=list[ItemRead])
def list_deleted_items(session: SessionDep, empresa_id: CurrentCompanyId):
    return service.list_deleted_items(session, empresa_id)


@router.patch("/{item_id}", response_model=ItemRead)
def update_item(item_id: int, data: ItemUpdate, session: SessionDep, empresa_id: CurrentCompanyId):
    return service.update_item(session, item_id, data, empresa_id)


@router.delete("/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_item(item_id: int, session: SessionDep, empresa_id: CurrentCompanyId):
    service.delete_item(session, item_id, empresa_id)


@router.post("/{item_id}/stock-movements", response_model=ItemRead)
def add_stock(
    item_id: int, data: StockMovementCreate, session: SessionDep, empresa_id: CurrentCompanyId
):
    return service.add_stock(session, item_id, empresa_id, data.cantidad)


@router.post("/stock-movements/bulk", response_model=list[ItemRead])
def add_stock_bulk(
    data: BulkStockMovementCreate, session: SessionDep, empresa_id: CurrentCompanyId
):
    return service.add_stock_bulk(session, empresa_id, data.lineas)


@router.post("/{item_id}/restore", response_model=ItemRead)
def restore_item(item_id: int, session: SessionDep, empresa_id: CurrentCompanyId):
    return service.restore_item(session, item_id, empresa_id)


@router.put("/{item_id}/image", status_code=status.HTTP_204_NO_CONTENT)
def upload_item_image(
    item_id: int,
    file: UploadFile,
    session: SessionDep,
    storage: StorageDep,
    empresa_id: CurrentCompanyId,
):
    # Se lee con tope (el maximo + 1 byte), como el logo: nunca se carga en memoria mas que eso.
    contenido = file.file.read(MAX_FILE_SIZE + 1)
    service.save_image(session, storage, item_id, empresa_id, contenido, file.content_type)


@router.get("/{item_id}/image")
def get_item_image(
    item_id: int, session: SessionDep, storage: StorageDep, empresa_id: CurrentCompanyId
):
    contenido, media_type = service.read_image(session, storage, item_id, empresa_id)
    return Response(content=contenido, media_type=media_type)


@router.delete("/{item_id}/image", status_code=status.HTTP_204_NO_CONTENT)
def remove_item_image(
    item_id: int, session: SessionDep, storage: StorageDep, empresa_id: CurrentCompanyId
):
    service.remove_image(session, storage, item_id, empresa_id)
