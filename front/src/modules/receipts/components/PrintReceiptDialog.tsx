import { Button, Dialog } from "@chakra-ui/react";

import type { Company } from "../../company";
import type { Receipt } from "../types";
import { ReceiptPrintSheet } from "./ReceiptPrintSheet";

type Props = {
  receipt: Receipt;
  company: Company | undefined;
  onClose: () => void;
};

// La pregunta que aparece justo después de crear un recibo (historia 4f)
export function PrintReceiptDialog({ receipt, company, onClose }: Props) {
  // window.print() espera a que se cierre la ventana de impresión; después se vuelve a la lista
  function handlePrint() {
    window.print();
    onClose();
  }

  return (
    <>
      <ReceiptPrintSheet receipt={receipt} company={company} />
      {/* Esc y el clic afuera cierran como «No imprimir», igual que las demás ventanas */}
      <Dialog.Root open onOpenChange={(details) => !details.open && onClose()}>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content>
            <Dialog.Header>
              <Dialog.Title>¿Imprimir el recibo {receipt.numero}?</Dialog.Title>
            </Dialog.Header>
            <Dialog.Footer>
              <Button variant="outline" onClick={onClose}>
                No imprimir
              </Button>
              {/* Sin los datos de la empresa la hoja saldría sin nombre, NIT ni logo */}
              <Button colorPalette="brand" onClick={handlePrint} disabled={!company}>
                Imprimir
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Dialog.Root>
    </>
  );
}
