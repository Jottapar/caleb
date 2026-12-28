from sqlmodel import SQLModel


class EntryTypeCreate(SQLModel):
    nombre: str


class EntryTypeRead(SQLModel):
    id: int
    nombre: str
    activo: bool
