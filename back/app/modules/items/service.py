from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import case, false, func
from sqlalchemy.dialects.postgresql import array as pg_array
from sqlmodel import Session, select

from app.core.codes import next_code
from app.core.database import save_or_raise
from app.core.errors import BusinessError, NotFoundError
from app.core.images import (
    company_folder,
    read_record_image,
    remove_record_image,
    save_record_image,
)
from app.core.mixins import utc_now
from app.core.pagination import PAGE_SIZE, contains_pattern, offset
from app.core.storage import Storage
from app.core.units import PRESENTATION, UNITS, fits_item_unit, from_item_unit, to_item_unit
from app.modules.companies.models import Company
from app.modules.items.models import FOUR_DECIMALS, InventoryMovement, Item
from app.modules.items.schemas import ItemBase, ItemRead, ItemUpdate, StockMovementLine
from app.modules.taxes.models import Tax
from app.modules.technical_sheets.messages import in_use_message
from app.modules.technical_sheets.models import TechnicalSheet, TechnicalSheetItemLine
from app.modules.technical_sheets.queries import active_sheets

# Lo que cabe en `items.presentacion`: mas largo, la base lo rechazaria con un error 500
MAX_PRESENTATION_LENGTH = 30


def _validate_item(nombre: str, se_vende: bool, es_insumo: bool) -> None:
    if not nombre.strip():
        raise BusinessError("El nombre del producto es obligatorio")
    if not se_vende and not es_insumo:
        raise BusinessError("El producto debe venderse, ser insumo, o las dos cosas")


def _validate_content(contenido: Decimal | None) -> None:
    # Se guarda con 4 decimales: lo que redondeado quede en 0 (0,00001) tambien se rechaza, porque
    # el costo de una unidad dividiria por cero. Al editar puede llegar null.
    if contenido is None or contenido.quantize(FOUR_DECIMALS, rounding=ROUND_HALF_UP) <= 0:
        raise BusinessError("El contenido debe ser mayor a cero")


def _validate_presentation(presentacion: str) -> None:
    """El nombre del empaque ya sin espacios en los extremos. Vacio es valido: se compra por medida."""
    if len(presentacion) > MAX_PRESENTATION_LENGTH:
        raise BusinessError(
            f"El nombre del empaque no puede pasar de {MAX_PRESENTATION_LENGTH} caracteres"
        )


def _validate_initial_unit(unidad_inicial: str, unidad: str) -> None:
    """La cantidad inicial viene en presentaciones o en la familia del producto, como la compra."""
    if not fits_item_unit(unidad_inicial, unidad):
        raise BusinessError(
            f"La cantidad inicial no puede ir en «{unidad_inicial}» si el producto esta en {unidad}"
        )


def _validate_sale_unit(unidad_venta: str, unidad: str) -> None:
    """Se vende por su empaque o en una unidad de su familia (historia 3y)."""
    if not fits_item_unit(unidad_venta, unidad):
        raise BusinessError(f"El producto no se puede vender en «{unidad_venta}» si esta en {unidad}")


def _validate_unit(unidad: str) -> None:
    if unidad not in UNITS:
        raise BusinessError(f"La unidad «{unidad}» no está en la lista de unidades")


def _validate_tax(session: Session, impuesto_id: int, empresa_id: int) -> None:
    tax = session.exec(
        select(Tax).where(Tax.id == impuesto_id, Tax.empresa_id == empresa_id)
    ).first()
    if not tax:
        raise BusinessError(f"Impuesto invalido: {impuesto_id}")


def _validate_code_or_box(codigo_fabricante: str, sin_codigo_fabricante: bool) -> None:
    """El codigo del fabricante o la casilla «No trae codigo de barras», nunca las dos ni ninguna
    (historia 3w). Recibe los valores con los que quedaria el producto."""
    if codigo_fabricante and sin_codigo_fabricante:
        raise BusinessError(
            "Un producto con codigo de barras del fabricante no puede estar marcado sin codigo de barras"
        )
    if not codigo_fabricante and not sin_codigo_fabricante:
        raise BusinessError(
            "El codigo de barras del fabricante es obligatorio, o marca que no trae codigo de barras"
        )


def _validate_manufacturer_code(
    session: Session, codigo_fabricante: str, empresa_id: int, item_id: int | None = None
) -> None:
    """Vacio es valido: el codigo del fabricante es opcional (historia 3v). Solo numeros 0-9:
    `isascii()` deja fuera digitos de otros alfabetos que `isdigit()` si acepta (como «²»).
    `item_id` es el producto que se edita, para que no choque con su propio codigo."""
    if not codigo_fabricante:
        return
    if not (codigo_fabricante.isascii() and codigo_fabricante.isdigit()):
        raise BusinessError("El codigo de barras del fabricante solo puede tener numeros")
    # Lo que cabe en la columna (varchar(50)): mas largo, la base lo rechazaria con un error 500
    if len(codigo_fabricante) > 50:
        raise BusinessError("El codigo de barras del fabricante no puede tener mas de 50 numeros")
    if _manufacturer_code_taken(session, codigo_fabricante, empresa_id, item_id):
        raise _repeated_manufacturer_code(codigo_fabricante)


def _manufacturer_code_taken(
    session: Session, codigo_fabricante: str, empresa_id: int, item_id: int | None
) -> bool:
    """¿Otro producto de la empresa ya tiene ese codigo del fabricante?"""
    # A proposito sin `active_items()`: el codigo de un producto eliminado queda reservado,
    # asi restaurarlo nunca choca con otro.
    otro = session.exec(
        select(Item.id).where(
            Item.empresa_id == empresa_id,
            Item.codigo_fabricante == codigo_fabricante,
            Item.id != item_id,
        )
    ).first()
    return otro is not None


def _repeated_manufacturer_code(codigo_fabricante: str) -> BusinessError:
    """El error de un codigo del fabricante repetido: el mismo si lo encuentra la busqueda o si lo
    frena la base."""
    return BusinessError(
        f"Ya hay otro producto con el codigo de barras del fabricante {codigo_fabricante}"
    )


def _save(session: Session, item: Item, commit: bool) -> None:
    """Guarda el producto; si la base frena su codigo del fabricante, el mismo mensaje de la
    busqueda. El del codigo `P` no se atrapa: lo genera Caleb con la empresa bloqueada, y si
    fallara seria un error del codigo, que debe subir como 500 (decision del 2026-12-26)."""
    save_or_raise(
        session,
        "uq_items_empresa_codigo_fabricante",
        _repeated_manufacturer_code(item.codigo_fabricante),
        commit,
    )


def _generate_code(session: Session, empresa_id: int) -> str:
    return next_code(session, Item, empresa_id, "P")



def _names_of_sheets_using(session: Session, item: Item, solo_activas: bool) -> list[str]:
    """Los nombres (ordenados) de las fichas tecnicas que llevan este insumo.

    `solo_activas` en True cuenta solo las activas (lo que bloquea desactivar); en False, todas
    (lo que bloquea eliminar). Parte de active_sheets(): una ficha eliminada ya no bloquea, el
    usuario no la ve (historia 7d).
    """
    consulta = (
        active_sheets()
        .with_only_columns(TechnicalSheet.nombre)
        .join(TechnicalSheetItemLine, TechnicalSheetItemLine.ficha_tecnica_id == TechnicalSheet.id)
        .where(
            TechnicalSheetItemLine.item_id == item.id,
            TechnicalSheet.empresa_id == item.empresa_id,
        )
        .order_by(TechnicalSheet.nombre)
    )
    if solo_activas:
        consulta = consulta.where(TechnicalSheet.activo)
    return list(session.exec(consulta).all())


def _validate_not_used_by_active_sheets(session: Session, item: Item) -> None:
    """Un insumo que una ficha tecnica activa necesita no se puede desactivar."""
    nombres = _names_of_sheets_using(session, item, solo_activas=True)
    if nombres:
        raise BusinessError(in_use_message("desactivar", item.nombre, nombres, "lo"))


def _validate_not_used_by_any_sheet(session: Session, item: Item) -> None:
    """Un insumo que una ficha tecnica usa, activa o inactiva, no se puede eliminar."""
    nombres = _names_of_sheets_using(session, item, solo_activas=False)
    if nombres:
        raise BusinessError(in_use_message("eliminar", item.nombre, nombres, "lo"))


def lock_items(session: Session, item_ids: list[int]) -> None:
    """Bloquea las filas de esos productos hasta el commit, antes de validar sus existencias: otra
    peticion que quiera bloquear alguno de ellos espera a que esta termine, y al seguir suma las
    existencias que ya dejo la primera. Asi dos ventas a la vez no venden la misma ultima unidad.

    Se bloquean en orden de id: si una peticion tomara Pan y luego Leche y otra Leche y luego Pan,
    cada una esperaria a la otra para siempre, y Postgres cancelaria una con un error."""
    if not item_ids:
        return
    session.exec(
        select(Item.id).where(Item.id.in_(item_ids)).order_by(Item.id).with_for_update()
    ).all()


def get_stock(session: Session, item_id: int) -> Decimal:
    signo = case((InventoryMovement.tipo == "salida", -1), else_=1)
    total = session.exec(
        select(func.sum(InventoryMovement.cantidad * signo)).where(
            InventoryMovement.item_id == item_id
        )
    ).one()
    return total if total is not None else Decimal(0)


def _stock_in(existencias: Decimal, unidad: str, item: Item) -> Decimal:
    """Las existencias dichas en otra unidad, con dos decimales: 2.650 ml son 11,04 botellas."""
    en_unidad = from_item_unit(existencias, unidad, item.unidad, item.contenido)
    return en_unidad.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _with_stock(session: Session, item: Item) -> ItemRead:
    existencias = get_stock(session, item.id)
    compra = PRESENTATION if item.se_compra_por_empaque else item.unidad
    return ItemRead(
        **item.model_dump(),
        costo_unidad=item.costo_unidad_redondeado,
        costo_unidad_venta=item.costo_unidad_venta,
        existencias=existencias,
        existencias_compra=_stock_in(existencias, compra, item),
        existencias_venta=_stock_in(existencias, item.unidad_venta, item),
    )


def validate_new_item(session: Session, empresa_id: int, data: ItemBase) -> None:
    """Todas las validaciones de un producto nuevo, sin escribir nada. Separada de `create_item`
    para que la compra (historia 8g) valide sus productos nuevos antes de guardar cualquier cosa."""
    _validate_item(data.nombre, data.se_vende, data.es_insumo)
    _validate_content(data.contenido)
    _validate_unit(data.unidad)
    _validate_sale_unit(data.unidad_venta, data.unidad)
    _validate_presentation(data.presentacion.strip())
    _validate_tax(session, data.impuesto_id, empresa_id)
    codigo_fabricante = data.codigo_fabricante.strip()
    _validate_code_or_box(codigo_fabricante, data.sin_codigo_fabricante)
    _validate_manufacturer_code(session, codigo_fabricante, empresa_id)


def add_new_item(session: Session, empresa_id: int, data: ItemBase) -> Item:
    """Agrega a la sesion un producto ya validado con `validate_new_item`, con su codigo `P`, y
    le da id (`flush`). No hace `commit`: lo hace quien llama, cuando todo lo demas esta listo."""
    item = Item(
        **data.model_dump(exclude={"codigo_fabricante", "presentacion"}),
        # Se guardan sin los espacios de los extremos (historia 3v)
        codigo_fabricante=data.codigo_fabricante.strip(),
        presentacion=data.presentacion.strip(),
        empresa_id=empresa_id,
        # Lo genera siempre Caleb (historia 3t): nadie lo escribe
        codigo=_generate_code(session, empresa_id),
    )
    session.add(item)
    _save(session, item, commit=False)
    return item


def create_item(
    session: Session,
    empresa_id: int,
    nombre: str,
    impuesto_id: int,
    contenido: Decimal,
    unidad_inicial: str,
    unidad_venta: str,
    unidad: str = "und",
    presentacion: str = "",
    costo: Decimal = Decimal(0),
    precio_venta: Decimal = Decimal(0),
    se_vende: bool = True,
    es_insumo: bool = False,
    cantidad_inicial: Decimal = Decimal(0),
    codigo_fabricante: str = "",
    sin_codigo_fabricante: bool = False,
) -> ItemRead:
    data = ItemBase(
        nombre=nombre,
        impuesto_id=impuesto_id,
        contenido=contenido,
        unidad=unidad,
        presentacion=presentacion,
        costo=costo,
        unidad_venta=unidad_venta,
        precio_venta=precio_venta,
        se_vende=se_vende,
        es_insumo=es_insumo,
        codigo_fabricante=codigo_fabricante,
        sin_codigo_fabricante=sin_codigo_fabricante,
    )
    validate_new_item(session, empresa_id, data)
    _validate_initial_unit(unidad_inicial, unidad)
    item = add_new_item(session, empresa_id, data)

    if cantidad_inicial > 0:
        session.add(
            InventoryMovement(
                empresa_id=empresa_id,
                item_id=item.id,
                tipo="entrada",
                # Se escribe como se compra (12 botellas) y entra en la unidad del producto
                # (1.440 ml), con la misma cuenta de la linea de compra.
                cantidad=to_item_unit(cantidad_inicial, unidad_inicial, item.unidad, item.contenido),
                costo_unitario=item.costo_unidad_redondeado,
                origen="ajuste_manual",
                origen_id=item.id,
            )
        )

    session.commit()
    session.refresh(item)
    return _with_stock(session, item)


def active_items():
    """El `select` de productos que NO estan eliminados. Es el unico filtro de borrado logico:
    listar, buscar por id, vender en un recibo y agregar un insumo a una ficha parten de aqui, asi
    ninguna consulta se acuerda del filtro a mano. El historial (recibos, fichas ya guardadas) no
    lo usa: sigue viendo todo."""
    return select(Item).where(Item.deleted_at.is_(None))


def deleted_items():
    """El espejo de `active_items()`: el `select` de los productos soft eliminados."""
    return select(Item).where(Item.deleted_at.is_not(None))


def list_deleted_items(session: Session, empresa_id: int) -> list[ItemRead]:
    """Los productos soft eliminados de la empresa, para ofrecer restaurarlos."""
    items = session.exec(deleted_items().where(Item.empresa_id == empresa_id)).all()
    return [_with_stock(session, item) for item in items]


# La pantalla decide que items se listan: Productos los que se venden, Insumos los que son insumo.
# Un item con las dos marcas sale en las dos (historia 3z). «todos» trae productos e insumos
# juntos, como los ofrece la compra (historia 3aa): todo item se vende, es insumo o las dos.
# Las palabras de menos de 3 letras no hacen parecidos a dos productos: «de» o «x» no cuentan
# (decision del 2026-12-18).
MIN_SIMILAR_WORD = 3


def _shares_a_word(nombre: str):
    """La condicion «el nombre del item comparte una palabra de 3 letras o mas con `nombre`», sin
    mayusculas ni tildes: «harina de trigo» encuentra «Harina», y «pan» no encuentra «Empanada»
    porque se comparan palabras enteras, no pedazos. Si lo escrito no tiene ninguna palabra de
    3 letras o mas no hay con que comparar: no coincide ninguno (no «todos»)."""
    palabras = {palabra for palabra in nombre.split() if len(palabra) >= MIN_SIMILAR_WORD}
    if not palabras:
        return false()
    escritas = pg_array([func.lower(func.unaccent(palabra)) for palabra in palabras])
    del_item = func.regexp_split_to_array(func.lower(func.unaccent(Item.nombre)), r"\s+")
    # `&&` es «tienen algun elemento en comun» entre dos arreglos de Postgres
    return del_item.op("&&")(escritas)


SCREENS = {
    "productos": Item.se_vende.is_(True),
    "insumos": Item.es_insumo.is_(True),
    "todos": Item.se_vende.is_(True) | Item.es_insumo.is_(True),
}


def list_items(
    session: Session,
    empresa_id: int,
    page: int,
    pantalla: str,
    search: str,
    activo: bool | None,
    codigo: str,
    codigo_fabricante: str,
    codigo_fabricante_vacio: bool,
    parecido: str,
) -> tuple[list[ItemRead], int]:
    """Una pagina de los items de una pantalla, ordenados por nombre, y cuantos hay en total.
    `search` filtra por parte del nombre y `activo`, si viene, por activos o inactivos; los tres
    filtros de codigo son para escanear (historia 3ab) y `parecido` para el aviso de nombres
    parecidos (historia 3ac). El total cuenta solo los que coinciden."""
    if pantalla not in SCREENS:
        raise BusinessError(f"Pantalla invalida: {pantalla}")
    query = active_items().where(Item.empresa_id == empresa_id, SCREENS[pantalla])
    if search.strip():
        # Sin mayusculas ni tildes, como en terceros (historia 2q)
        query = query.where(
            func.unaccent(Item.nombre).ilike(
                func.unaccent(contains_pattern(search.strip())), escape="\\"
            )
        )
    if activo is not None:
        query = query.where(Item.activo == activo)
    # Los codigos se comparan exactos y sin los espacios de los extremos, como se guardan. Vacio
    # no filtra: un codigo vacio no identifica a nadie, y el front no debe preguntar con el.
    if codigo.strip():
        # El de Caleb o el del fabricante (recibo, historia 3v): nunca chocan, el del fabricante
        # es solo numeros. Los items sin codigo del fabricante lo tienen en "", pero aqui
        # `codigo` no esta vacio, asi que "" nunca coincide.
        query = query.where(
            (Item.codigo == codigo.strip()) | (Item.codigo_fabricante == codigo.strip())
        )
    if codigo_fabricante.strip():
        # Solo el del fabricante: la compra no busca por el de Caleb (decision del 2026-12-15)
        query = query.where(Item.codigo_fabricante == codigo_fabricante.strip())
    if parecido.strip():
        query = query.where(_shares_a_word(parecido))
    if codigo_fabricante_vacio:
        # Los de la lista de «Asignar a un producto que ya tengo» (8h): tambien los que tienen
        # marcada la casilla «No trae codigo de barras», porque asignarles uno la quita
        query = query.where(Item.codigo_fabricante == "")
    total = session.exec(select(func.count()).select_from(query.subquery())).one()
    items = session.exec(
        # El id desempata los nombres repetidos, para que un item no salte de una pagina a otra
        query.order_by(Item.nombre, Item.id).offset(offset(page)).limit(PAGE_SIZE)
    ).all()
    return [_with_stock(session, item) for item in items], total


def get_by_id(session: Session, item_id: int, empresa_id: int) -> Item:
    item = session.exec(
        active_items().where(Item.id == item_id, Item.empresa_id == empresa_id)
    ).first()
    if not item:
        raise NotFoundError("Producto", item_id)
    return item


def _has_movements(session: Session, item_id: int) -> bool:
    """True si el producto tiene algun movimiento de inventario. Con movimientos, su contenido queda
    fijo: cancelar y corregir una compra convierten lo que entro con el contenido de hoy."""
    movimiento = session.exec(
        select(InventoryMovement.id).where(InventoryMovement.item_id == item_id)
    ).first()
    return movimiento is not None


def update_item(session: Session, item_id: int, data: ItemUpdate, empresa_id: int) -> ItemRead:
    item = get_by_id(session, item_id, empresa_id)
    cambios = data.model_dump(exclude_unset=True)
    # Se valida con los valores que quedarian despues del cambio: lo enviado, o lo que ya tenia.
    _validate_item(
        cambios.get("nombre", item.nombre),
        cambios.get("se_vende", item.se_vende),
        cambios.get("es_insumo", item.es_insumo),
    )
    if "contenido" in cambios:
        _validate_content(cambios["contenido"])
        # Solo si cambia de verdad: el formulario lo manda siempre (code review de Compras,
        # 2026-12-18)
        if cambios["contenido"] != item.contenido and _has_movements(session, item.id):
            raise BusinessError(
                f"No se puede cambiar el contenido de {item.nombre} porque ya tiene movimientos de "
                "inventario. Si cambio el contenido, es otro producto: crealo aparte"
            )
    if "unidad_venta" in cambios:
        _validate_sale_unit(cambios["unidad_venta"], item.unidad)
    if "presentacion" in cambios:
        cambios["presentacion"] = cambios["presentacion"].strip()
        _validate_presentation(cambios["presentacion"])
    if "codigo_fabricante" in cambios:
        cambios["codigo_fabricante"] = cambios["codigo_fabricante"].strip()
        _validate_manufacturer_code(session, cambios["codigo_fabricante"], empresa_id, item.id)
    # Solo cuando la edicion trae el codigo o la casilla (el formulario siempre manda los dos):
    # activar, desactivar y lo demas no lo piden, asi un producto viejo se completa al editarlo.
    if "codigo_fabricante" in cambios or "sin_codigo_fabricante" in cambios:
        _validate_code_or_box(
            cambios.get("codigo_fabricante", item.codigo_fabricante),
            cambios.get("sin_codigo_fabricante", item.sin_codigo_fabricante),
        )
    if "impuesto_id" in cambios:
        _validate_tax(session, cambios["impuesto_id"], empresa_id)
    # Solo importa cuando se desactiva un producto que hoy esta activo
    if cambios.get("activo") is False and item.activo:
        _validate_not_used_by_active_sheets(session, item)

    item.sqlmodel_update(cambios)
    session.add(item)
    _save(session, item, commit=True)
    session.refresh(item)
    return _with_stock(session, item)


def add_stock(session: Session, item_id: int, empresa_id: int, cantidad: Decimal) -> ItemRead:
    if cantidad <= 0:
        raise BusinessError("La cantidad a agregar debe ser mayor a cero")

    item = get_by_id(session, item_id, empresa_id)
    session.add(
        InventoryMovement(
            empresa_id=empresa_id,
            item_id=item.id,
            tipo="entrada",
            cantidad=cantidad,
            costo_unitario=item.costo_unidad_redondeado,
            origen="ajuste_manual",
            origen_id=item.id,
        )
    )
    session.commit()
    session.refresh(item)
    return _with_stock(session, item)


def add_stock_bulk(
    session: Session, empresa_id: int, lineas: list[StockMovementLine]
) -> list[ItemRead]:
    items = []
    for linea in lineas:
        if linea.cantidad <= 0:
            raise BusinessError("La cantidad a agregar debe ser mayor a cero")
        items.append(get_by_id(session, linea.item_id, empresa_id))

    for linea, item in zip(lineas, items):
        session.add(
            InventoryMovement(
                empresa_id=empresa_id,
                item_id=item.id,
                tipo="entrada",
                cantidad=linea.cantidad,
                costo_unitario=item.costo_unidad_redondeado,
                origen="ajuste_manual",
                origen_id=item.id,
            )
        )

    session.commit()
    resultado = []
    for item in items:
        session.refresh(item)
        resultado.append(_with_stock(session, item))
    return resultado


def delete_item(session: Session, item_id: int, empresa_id: int) -> None:
    item = get_by_id(session, item_id, empresa_id)
    _validate_not_used_by_any_sheet(session, item)
    # Borrado logico: la fila se queda (los recibos y los movimientos la siguen apuntando) y solo se
    # marca la fecha. El autor lo llena la auditoria.
    item.deleted_at = utc_now()
    session.add(item)
    session.commit()


def restore_item(session: Session, item_id: int, empresa_id: int) -> ItemRead:
    """Devuelve un producto soft eliminado a la lista. No toca `activo`, la imagen ni las existencias."""
    # Se busca solo entre los soft eliminados de la empresa: uno que no lo esta, o es de otra
    # empresa, da "no encontrado".
    item = session.exec(
        deleted_items().where(Item.id == item_id, Item.empresa_id == empresa_id)
    ).first()
    if not item:
        raise NotFoundError("Producto", item_id)
    item.deleted_at = None
    item.deleted_by_id = None
    session.add(item)
    session.commit()
    session.refresh(item)
    return _with_stock(session, item)


def save_image(
    session: Session,
    storage: Storage,
    item_id: int,
    empresa_id: int,
    contenido: bytes,
    content_type: str,
) -> None:
    """Guarda la imagen del producto en la carpeta `productos/` de su empresa (ver core/images)."""
    item = get_by_id(session, item_id, empresa_id)
    empresa = session.get(Company, empresa_id)
    carpeta = f"{company_folder(empresa.nombre, empresa_id)}/productos"
    save_record_image(session, storage, item, carpeta, contenido, content_type)


def read_image(
    session: Session, storage: Storage, item_id: int, empresa_id: int
) -> tuple[bytes, str]:
    """La imagen del producto: sus bytes y su tipo (`image/png`...). 404 si no tiene."""
    item = get_by_id(session, item_id, empresa_id)
    return read_record_image(storage, item.imagen_ruta)


def remove_image(session: Session, storage: Storage, item_id: int, empresa_id: int) -> None:
    """Quita la imagen del producto y borra el archivo. Sin imagen, no hace nada."""
    item = get_by_id(session, item_id, empresa_id)
    remove_record_image(session, storage, item)
