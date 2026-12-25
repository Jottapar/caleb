from sqlmodel import SQLModel


class ExpenseTypeCreate(SQLModel):
    nombre: str


class ExpenseTypeRead(SQLModel):
    id: int
    nombre: str
    activo: bool
