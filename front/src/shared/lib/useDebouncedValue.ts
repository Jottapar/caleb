import { useEffect, useState } from "react";

// Lo que se escribe en un buscador, pero recién cuando se deja de escribir por `delay` ms
// (historia 3z). Así una búsqueda que va al backend no hace una petición por cada letra:
// escribir «jose» de corrido pide solo «jose», no «j», «jo» y «jos».
// Recibe el valor de ahora y devuelve el último que se quedó quieto.
export function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);

  // Un temporizador es algo externo a React: se arma con cada cambio y se cancela si llega otro
  // antes de que se cumpla.
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);

  return debounced;
}
