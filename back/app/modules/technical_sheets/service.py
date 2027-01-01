from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import func, union_all
from sqlalchemy.orm.attributes import flag_modified
from sqlmodel import Session, select

from app.core.codes import next_code
from app.core.errors import BusinessError, NotFoundError
from app.core.images import (
    company_folder,
    read_record_image,
    remove_record_image,
    save_record_image,
)
from app.core.logger import logger
from app.core.mixins import utc_now
from app.core.pagination import PAGE_SIZE, contains_pattern, offset
from app.core.storage import Storage
from app.core.units import convert, same_family
from app.modules.companies.models import Company
from app.modules.items import service as items_service
from app.modules.items.models import Item
from app.modules.services.models import Service
from app.modules.taxes.models import Tax
from app.modules.technical_sheets.messages import in_use_message
from app.modules.technical_sheets.models import (
    TechnicalSheet,
    TechnicalSheetChildLine,
    TechnicalSheetItemLine,
    TechnicalSheetServiceLine,
)
from app.modules.technical_sheets.queries import active_sheets, deleted_sheets
from app.modules.technical_sheets.schemas import (
    SheetChildLineCreate,
    SheetChildLineRead,
    SheetItemLineCreate,
    SheetItemLineRead,
    SheetServiceLineCreate,
    SheetServiceLineRead,
    TechnicalSheetCreate,
    TechnicalSheetRead,
    TechnicalSheetUpdate,
)


def _validate_tax(session: Session, impuesto_id: int, empresa_id: int) -> None:
    tax = session.exec(
        select(Tax).where(Tax.id == impuesto_id, Tax.empresa_id == empresa_id)
    ).first()
    if not tax:
        raise BusinessError(f"Impuesto invalido: {impuesto_id}")


def _validate_supplies(
    session: Session, insumos: list[SheetItemLineCreate], empresa_id: int
) -> None:
    item_ids = [linea.item_id for linea in insumos]
    if len(item_ids) != len(set(item_ids)):
        raise BusinessError("Un insumo no se puede repetir en la ficha tecnica")

    for linea in insumos:
        if linea.cantidad <= 0:
            raise BusinessError("La cantidad de cada insumo debe ser mayor a cero")
        # Filtrar por empresa hace que un item de otra empresa se trate como inexistente, y
        # active_items() hace lo mismo con uno eliminado
        item = session.exec(
            items_service.active_items().where(
                Item.id == linea.item_id, Item.empresa_id == empresa_id
            )
        ).first()
        if not item:
            raise BusinessError(f"Insumo invalido: {linea.item_id}")
        if not item.es_insumo:
            raise BusinessError(f"{item.nombre} no esta marcado como insumo")
        # Una ficha no nace ni se edita con un insumo apagado (historia 7i), aunque ya lo llevara
        if not item.activo:
            raise BusinessError(f"{item.nombre} esta inactivo: no puede ir en una ficha tecnica")
        if not same_family(linea.unidad, item.unidad):
            raise BusinessError(
                f"La unidad «{linea.unidad}» no sirve para {item.nombre}, que está en {item.unidad}"
            )


def _validate_services(
    session: Session, servicios: list[SheetServiceLineCreate], empresa_id: int
) -> None:
    service_ids = [linea.servicio_id for linea in servicios]
    if len(service_ids) != len(set(service_ids)):
        raise BusinessError("Un servicio no se puede repetir en la ficha tecnica")

    for linea in servicios:
        if linea.cantidad <= 0:
            raise BusinessError("La cantidad de cada servicio debe ser mayor a cero")
        service = session.exec(
            select(Service).where(
                Service.id == linea.servicio_id, Service.empresa_id == empresa_id
            )
        ).first()
        if not service:
            raise BusinessError(f"Servicio invalido: {linea.servicio_id}")


def _has_children(session: Session, sheet_id: int) -> bool:
    return (
        session.exec(
            select(TechnicalSheetChildLine.id)
            .where(TechnicalSheetChildLine.ficha_tecnica_id == sheet_id)
            .limit(1)
        ).first()
        is not None
    )


def _names_of_parents(session: Session, sheet: TechnicalSheet, solo_activas: bool) -> list[str]:
    """Los nombres (ordenados) de las fichas padre que llevan esta ficha como hija.

    `solo_activas` en True cuenta solo las padres activas (lo que bloquea desactivar); en False,
    todas (lo que bloquea eliminar: la padre quedaria rota aunque este inactiva).
    """
    # Parte de active_sheets(): una padre eliminada ya no bloquea, el usuario no la ve (7d)
    consulta = (
        active_sheets()
        .with_only_columns(TechnicalSheet.nombre)
        .join(
            TechnicalSheetChildLine,
            TechnicalSheetChildLine.ficha_tecnica_id == TechnicalSheet.id,
        )
        .where(
            TechnicalSheetChildLine.ficha_hija_id == sheet.id,
            TechnicalSheet.empresa_id == sheet.empresa_id,
        )
        .order_by(TechnicalSheet.nombre)
    )
    if solo_activas:
        consulta = consulta.where(TechnicalSheet.activo)
    return list(session.exec(consulta).all())


def _recipe_names(session: Session, sheet: TechnicalSheet, eliminados: bool) -> list[str]:
    """Los nombres (ordenados) de los insumos y las fichas hijas que lleva esta ficha y que estan
    inactivos (`eliminados` en False) o soft eliminados (`eliminados` en True).

    Con alguno inactivo la ficha no se puede activar (historia 7i), y con alguno eliminado no se
    puede restaurar (historia 7j): se venderia con la receta apagada o rota."""
    if eliminados:
        item_roto = Item.deleted_at.is_not(None)
        hija_rota = TechnicalSheet.deleted_at.is_not(None)
    else:
        item_roto = Item.activo.is_(False)
        hija_rota = TechnicalSheet.activo.is_(False)
    insumos = (
        select(Item.nombre.label("nombre"))
        .join(TechnicalSheetItemLine, TechnicalSheetItemLine.item_id == Item.id)
        .where(
            TechnicalSheetItemLine.ficha_tecnica_id == sheet.id,
            Item.empresa_id == sheet.empresa_id,
            item_roto,
        )
    )
    hijas = (
        select(TechnicalSheet.nombre.label("nombre"))
        .join(TechnicalSheetChildLine, TechnicalSheetChildLine.ficha_hija_id == TechnicalSheet.id)
        .where(
            TechnicalSheetChildLine.ficha_tecnica_id == sheet.id,
            TechnicalSheet.empresa_id == sheet.empresa_id,
            hija_rota,
        )
    )
    # Una sola consulta con las dos listas juntas (UNION ALL), ordenada por Postgres como los
    # demas mensajes: sin distinguir mayusculas, «aceite» antes que «Salsa».
    juntos = union_all(insumos, hijas).subquery()
    return list(session.exec(select(juntos.c.nombre).order_by(juntos.c.nombre)).all())


def _validate_recipe_is_active(session: Session, sheet: TechnicalSheet, accion: str) -> None:
    """Una ficha que queda activa no puede llevar insumos ni fichas inactivas (historia 7i).
    `accion` es "activar" o "restaurar", para el mensaje."""
    inactivos = _recipe_names(session, sheet, eliminados=False)
    if inactivos:
        raise BusinessError(
            f"No se puede {accion} {sheet.nombre} porque lleva insumos o fichas inactivas: "
            f"{', '.join(inactivos)}"
        )


def _validate_children(
    session: Session,
    fichas: list[SheetChildLineCreate],
    empresa_id: int,
    sheet: TechnicalSheet | None = None,
) -> None:
    """Fichas dentro de fichas, de un solo nivel: una padre no puede ser hija de otra, y una hija
    no puede llevar hijas. `sheet` es la ficha que se edita; al crear no existe todavia."""
    hija_ids = [linea.ficha_hija_id for linea in fichas]
    if len(hija_ids) != len(set(hija_ids)):
        raise BusinessError("Una ficha no se puede repetir dentro de otra")
    # Solo cuenta ser hija de una padre no eliminada (historia 7d)
    if fichas and sheet is not None:
        if _names_of_parents(session, sheet, solo_activas=False):
            raise BusinessError(
                f"{sheet.nombre} ya va dentro de otra ficha: no puede llevar otras fichas"
            )
    for linea in fichas:
        if linea.cantidad <= 0:
            raise BusinessError("La cantidad de cada ficha dentro de otra debe ser mayor a cero")
        if sheet is not None and linea.ficha_hija_id == sheet.id:
            raise BusinessError("Una ficha técnica no puede ir dentro de sí misma")
        hija = session.exec(
            active_sheets().where(
                TechnicalSheet.id == linea.ficha_hija_id, TechnicalSheet.empresa_id == empresa_id
            )
        ).first()
        # Filtrar por empresa hace que una ficha de otra empresa se trate como inexistente, y
        # active_sheets() hace lo mismo con una eliminada
        if not hija:
            raise BusinessError(f"Ficha técnica inválida: {linea.ficha_hija_id}")
        if not hija.activo:
            raise BusinessError(f"{hija.nombre} está inactiva: no puede ir dentro de otra ficha")
        if _has_children(session, hija.id):
            raise BusinessError(
                f"{hija.nombre} ya lleva otras fichas: no puede ir dentro de otra ficha"
            )


def _generate_code(session: Session, empresa_id: int) -> str:
    return next_code(session, TechnicalSheet, empresa_id, "F")


def _own_lines(session: Session, sheet_id: int) -> tuple[list, list]:
    """Los insumos y los servicios de la ficha, cada fila junto con su insumo o su servicio."""
    filas_insumos = session.exec(
        select(TechnicalSheetItemLine, Item)
        .join(Item, Item.id == TechnicalSheetItemLine.item_id)
        .where(TechnicalSheetItemLine.ficha_tecnica_id == sheet_id)
        .order_by(TechnicalSheetItemLine.id)
    ).all()
    filas_servicios = session.exec(
        select(TechnicalSheetServiceLine, Service)
        .join(Service, Service.id == TechnicalSheetServiceLine.servicio_id)
        .where(TechnicalSheetServiceLine.ficha_tecnica_id == sheet_id)
        .order_by(TechnicalSheetServiceLine.id)
    ).all()
    return list(filas_insumos), list(filas_servicios)


def _own_cost(filas_insumos: list, filas_servicios: list) -> Decimal:
    """Costo de los insumos y servicios de una ficha, sin redondear (se redondea solo al final)."""
    # El costo de una unidad del insumo (costo / contenido) esta en su unidad: la cantidad de la
    # linea se convierte a esa unidad antes de multiplicar (250 g de una harina de $4.000 el kg →
    # 0.25 x 4.000 = $1.000).
    costo_insumos = sum(
        (
            item.costo_unidad * convert(linea.cantidad, linea.unidad, item.unidad)
            for linea, item in filas_insumos
        ),
        Decimal(0),
    )
    costo_servicios = sum(
        (service.costo * linea.cantidad for linea, service in filas_servicios), Decimal(0)
    )
    return costo_insumos + costo_servicios


def sheet_cost(session: Session, sheet_id: int) -> Decimal:
    """El costo actual de una unidad de la ficha, sin redondear: sus insumos y servicios, mas el
    costo de cada hija por su cantidad. Como es un solo nivel, una hija no lleva hijas y basta con
    su costo propio. El precio de venta de la hija no cuenta."""
    costo = _own_cost(*_own_lines(session, sheet_id))
    hijas = session.exec(
        select(TechnicalSheetChildLine).where(TechnicalSheetChildLine.ficha_tecnica_id == sheet_id)
    ).all()
    for hija in hijas:
        costo += _own_cost(*_own_lines(session, hija.ficha_hija_id)) * hija.cantidad
    return costo


def _to_read(session: Session, sheet: TechnicalSheet) -> TechnicalSheetRead:
    filas_insumos, filas_servicios = _own_lines(session, sheet.id)
    filas_fichas = session.exec(
        select(TechnicalSheetChildLine, TechnicalSheet)
        .join(TechnicalSheet, TechnicalSheet.id == TechnicalSheetChildLine.ficha_hija_id)
        .where(TechnicalSheetChildLine.ficha_tecnica_id == sheet.id)
        .order_by(TechnicalSheetChildLine.id)
    ).all()

    insumos = [
        SheetItemLineRead(
            item_id=item.id,
            codigo=item.codigo,
            nombre=item.nombre,
            cantidad=linea.cantidad,
            unidad=linea.unidad,
            unidad_insumo=item.unidad,
            costo_unitario=item.costo_unidad_redondeado,
        )
        for linea, item in filas_insumos
    ]
    servicios = [
        SheetServiceLineRead(
            servicio_id=service.id,
            codigo=service.codigo,
            nombre=service.nombre,
            cantidad=linea.cantidad,
            costo_unitario=service.costo,
        )
        for linea, service in filas_servicios
    ]

    # El costo de cada hija, para mostrarlo en su fila. El de la ficha entera es el mismo calculo de
    # sheet_cost() (lo propio mas cada hija por su cantidad), hecho con las filas ya leidas aqui
    # para no volver a consultarlas.
    costo = _own_cost(filas_insumos, filas_servicios)
    fichas = []
    for linea, hija in filas_fichas:
        costo_hija = _own_cost(*_own_lines(session, hija.id))
        costo += costo_hija * linea.cantidad
        fichas.append(
            SheetChildLineRead(
                ficha_hija_id=hija.id,
                codigo=hija.codigo,
                nombre=hija.nombre,
                cantidad=linea.cantidad,
                costo_unitario=costo_hija.quantize(Decimal("0.01")),
            )
        )

    return TechnicalSheetRead(
        **sheet.model_dump(),
        costo=costo.quantize(Decimal("0.01")),
        costo_unidad=costo.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP),
        insumos=insumos,
        servicios=servicios,
        fichas=fichas,
    )


def _validate_sheet_data(
    session: Session,
    empresa_id: int,
    data: TechnicalSheetCreate,
    sheet: TechnicalSheet | None = None,
) -> None:
    """Las reglas de una ficha, las mismas al crearla y al editarla. Al editar llega `sheet`."""
    if not data.nombre.strip():
        raise BusinessError("El nombre de la ficha tecnica es obligatorio")
    if data.precio_venta < 0:
        raise BusinessError("El precio de venta no puede ser negativo")
    if not data.insumos and not data.servicios and not data.fichas:
        raise BusinessError(
            "La ficha tecnica necesita al menos un insumo, un servicio u otra ficha"
        )
    _validate_tax(session, data.impuesto_id, empresa_id)
    _validate_supplies(session, data.insumos, empresa_id)
    _validate_services(session, data.servicios, empresa_id)
    _validate_children(session, data.fichas, empresa_id, sheet)
    # Una ficha que no se vende solo sirve como hija, y una padre no puede ser hija
    if data.fichas and not data.se_vende:
        raise BusinessError("Una ficha que lleva otras fichas siempre se vende")


def _add_lines(
    session: Session, empresa_id: int, sheet_id: int, data: TechnicalSheetCreate
) -> None:
    for linea in data.insumos:
        session.add(
            TechnicalSheetItemLine(
                empresa_id=empresa_id,
                ficha_tecnica_id=sheet_id,
                item_id=linea.item_id,
                cantidad=linea.cantidad,
                unidad=linea.unidad,
            )
        )
    for linea in data.servicios:
        session.add(
            TechnicalSheetServiceLine(
                empresa_id=empresa_id,
                ficha_tecnica_id=sheet_id,
                servicio_id=linea.servicio_id,
                cantidad=linea.cantidad,
            )
        )
    for linea in data.fichas:
        session.add(
            TechnicalSheetChildLine(
                empresa_id=empresa_id,
                ficha_tecnica_id=sheet_id,
                ficha_hija_id=linea.ficha_hija_id,
                cantidad=linea.cantidad,
            )
        )


def _delete_lines(session: Session, sheet_id: int) -> None:
    """Borra todas las lineas de la ficha, de todas sus tablas. No hace commit: quien la llama
    decide cuando confirmar, para que el borrado quede en la misma transaccion que lo demas."""
    for modelo in (TechnicalSheetItemLine, TechnicalSheetServiceLine, TechnicalSheetChildLine):
        lineas = session.exec(select(modelo).where(modelo.ficha_tecnica_id == sheet_id)).all()
        for linea in lineas:
            session.delete(linea)
    # flush ejecuta los DELETE ya: antes de crear las lineas nuevas o de borrar la ficha
    session.flush()


def create_technical_sheet(
    session: Session, empresa_id: int, data: TechnicalSheetCreate
) -> TechnicalSheetRead:
    logger.debug(f"Creando ficha tecnica {data.nombre}")
    _validate_sheet_data(session, empresa_id, data)

    sheet = TechnicalSheet(
        empresa_id=empresa_id,
        codigo=_generate_code(session, empresa_id),
        nombre=data.nombre.strip(),
        precio_venta=data.precio_venta,
        impuesto_id=data.impuesto_id,
        se_vende=data.se_vende,
    )
    session.add(sheet)
    # flush asigna el id de la ficha sin cerrar la transaccion: las lineas se guardan en el mismo commit
    session.flush()

    _add_lines(session, empresa_id, sheet.id, data)

    session.commit()
    session.refresh(sheet)
    logger.info(f"Ficha tecnica creada | id={sheet.id} codigo={sheet.codigo}")
    return _to_read(session, sheet)


def list_technical_sheets(
    session: Session, empresa_id: int, page: int, search: str, activo: bool | None
) -> tuple[list[TechnicalSheetRead], int]:
    """Una pagina de las fichas de la empresa, ordenadas por nombre, y cuantas hay en total
    (historia 7k). `search` filtra por parte del nombre y `activo`, si viene, por activas o
    inactivas; el total cuenta solo las que coinciden."""
    query = active_sheets().where(TechnicalSheet.empresa_id == empresa_id)
    if search.strip():
        # Sin mayusculas ni tildes, como en productos (historia 3z)
        query = query.where(
            func.unaccent(TechnicalSheet.nombre).ilike(
                func.unaccent(contains_pattern(search.strip())), escape="\\"
            )
        )
    if activo is not None:
        query = query.where(TechnicalSheet.activo == activo)
    total = session.exec(select(func.count()).select_from(query.subquery())).one()
    sheets = session.exec(
        # El id desempata los nombres repetidos, para que una ficha no salte de una pagina a otra
        query.order_by(TechnicalSheet.nombre, TechnicalSheet.id)
        .offset(offset(page))
        .limit(PAGE_SIZE)
    ).all()
    return [_to_read(session, sheet) for sheet in sheets], total


def get_by_id(session: Session, sheet_id: int, empresa_id: int) -> TechnicalSheet:
    # Filtrar por empresa hace que una ficha de otra empresa se trate como inexistente, y
    # active_sheets() hace lo mismo con una eliminada
    sheet = session.exec(
        active_sheets().where(
            TechnicalSheet.id == sheet_id, TechnicalSheet.empresa_id == empresa_id
        )
    ).first()
    if not sheet:
        raise NotFoundError("Ficha tecnica", sheet_id)
    return sheet


def update_technical_sheet(
    session: Session, sheet_id: int, empresa_id: int, data: TechnicalSheetUpdate
) -> TechnicalSheetRead:
    logger.debug(f"Editando ficha tecnica id={sheet_id}")
    sheet = get_by_id(session, sheet_id, empresa_id)
    _validate_sheet_data(session, empresa_id, data, sheet)

    sheet.nombre = data.nombre.strip()
    sheet.precio_venta = data.precio_venta
    sheet.se_vende = data.se_vende
    sheet.impuesto_id = data.impuesto_id
    # Editar una ficha siempre cuenta como edicion. Las lineas son tablas aparte (sin relacion en
    # el modelo): si solo ellas cambian, SQLAlchemy no ve cambios en la ficha y su fecha y su
    # editor no se actualizarian. `flag_modified` la marca como modificada de todos modos.
    flag_modified(sheet, "updated_at")
    session.add(sheet)

    # Las lineas se reemplazan completas: se borran las viejas y se crean las que llegan,
    # todo en el mismo commit. Si algo falla, la ficha queda como estaba.
    _delete_lines(session, sheet.id)
    _add_lines(session, empresa_id, sheet.id, data)

    session.commit()
    session.refresh(sheet)
    logger.info(f"Ficha tecnica editada | id={sheet.id} codigo={sheet.codigo}")
    return _to_read(session, sheet)


def set_active(
    session: Session, sheet_id: int, empresa_id: int, activo: bool
) -> TechnicalSheetRead:
    sheet = get_by_id(session, sheet_id, empresa_id)
    # Solo importa al desactivar una ficha activa: una padre activa la necesita para venderse.
    if not activo and sheet.activo:
        padres = _names_of_parents(session, sheet, solo_activas=True)
        if padres:
            raise BusinessError(in_use_message("desactivar", sheet.nombre, padres, "la"))
    if activo and not sheet.activo:
        _validate_recipe_is_active(session, sheet, "activar")
    sheet.activo = activo
    session.add(sheet)
    session.commit()
    session.refresh(sheet)
    logger.info(f"Ficha tecnica {'activada' if activo else 'desactivada'} | id={sheet.id}")
    return _to_read(session, sheet)


def delete_technical_sheet(session: Session, sheet_id: int, empresa_id: int) -> None:
    """Borrado logico (historia 7d): marca `deleted_at` y la fila se queda, con sus lineas y su
    imagen, aunque la ficha este en recibos. `deleted_by_id` lo llena la auditoria."""
    sheet = get_by_id(session, sheet_id, empresa_id)
    # Una ficha que va dentro de otra (activa o inactiva) no se borra: la padre quedaria rota.
    padres = _names_of_parents(session, sheet, solo_activas=False)
    if padres:
        donde = "esa ficha" if len(padres) == 1 else "esas fichas"
        raise BusinessError(
            f"{in_use_message('eliminar', sheet.nombre, padres, 'la')}. Primero quitala de {donde}"
        )

    sheet.deleted_at = utc_now()
    session.add(sheet)
    session.commit()
    logger.info(f"Ficha tecnica eliminada | id={sheet_id}")


def list_deleted_technical_sheets(session: Session, empresa_id: int) -> list[TechnicalSheetRead]:
    """Las fichas soft eliminadas de la empresa, para ofrecer restaurarlas (historia 7j)."""
    sheets = session.exec(
        deleted_sheets().where(TechnicalSheet.empresa_id == empresa_id).order_by(TechnicalSheet.id)
    ).all()
    return [_to_read(session, sheet) for sheet in sheets]


def restore_technical_sheet(session: Session, sheet_id: int, empresa_id: int) -> TechnicalSheetRead:
    """Devuelve una ficha soft eliminada a la lista, con su codigo, sus lineas, su imagen y su
    estado (no toca `activo`). Mientras estuvo eliminada su receta pudo romperse, asi que antes se
    revisa y, si hace falta, se rechaza diciendo que arreglar (historia 7j)."""
    # Se busca solo entre las soft eliminadas de la empresa: una que no lo esta, o es de otra
    # empresa, da "no encontrada".
    sheet = session.exec(
        deleted_sheets().where(
            TechnicalSheet.id == sheet_id, TechnicalSheet.empresa_id == empresa_id
        )
    ).first()
    if not sheet:
        raise NotFoundError("Ficha tecnica", sheet_id)

    eliminados = _recipe_names(session, sheet, eliminados=True)
    if eliminados:
        raise BusinessError(
            f"No se puede restaurar {sheet.nombre} porque lleva cosas eliminadas: "
            f"{', '.join(eliminados)}. Restauralas primero"
        )
    if sheet.activo:
        _validate_recipe_is_active(session, sheet, "restaurar")
    # Un solo nivel (historia 7f): si una hija paso a llevar otras fichas, habria dos niveles
    hijas = session.exec(
        select(TechnicalSheet)
        .join(TechnicalSheetChildLine, TechnicalSheetChildLine.ficha_hija_id == TechnicalSheet.id)
        .where(TechnicalSheetChildLine.ficha_tecnica_id == sheet.id)
        .order_by(TechnicalSheet.nombre)
    ).all()
    for hija in hijas:
        if _has_children(session, hija.id):
            raise BusinessError(
                f"No se puede restaurar {sheet.nombre} porque {hija.nombre} ya lleva otras fichas"
            )

    sheet.deleted_at = None
    sheet.deleted_by_id = None
    session.add(sheet)
    session.commit()
    session.refresh(sheet)
    logger.info(f"Ficha tecnica restaurada | id={sheet.id}")
    return _to_read(session, sheet)


def save_image(
    session: Session,
    storage: Storage,
    sheet_id: int,
    empresa_id: int,
    contenido: bytes,
    content_type: str,
) -> None:
    """Guarda la imagen de la ficha en la carpeta `fichas/` de su empresa (ver core/images)."""
    sheet = get_by_id(session, sheet_id, empresa_id)
    empresa = session.get(Company, empresa_id)
    carpeta = f"{company_folder(empresa.nombre, empresa_id)}/fichas"
    save_record_image(session, storage, sheet, carpeta, contenido, content_type)


def read_image(
    session: Session, storage: Storage, sheet_id: int, empresa_id: int
) -> tuple[bytes, str]:
    """La imagen de la ficha: sus bytes y su tipo (`image/png`...). 404 si no tiene."""
    sheet = get_by_id(session, sheet_id, empresa_id)
    return read_record_image(storage, sheet.imagen_ruta)


def remove_image(session: Session, storage: Storage, sheet_id: int, empresa_id: int) -> None:
    """Quita la imagen de la ficha y borra el archivo. Sin imagen, no hace nada."""
    sheet = get_by_id(session, sheet_id, empresa_id)
    remove_record_image(session, storage, sheet)
