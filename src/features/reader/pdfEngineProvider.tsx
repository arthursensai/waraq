"use client";

import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { usePdfiumEngine } from "@embedpdf/engines/react";

type PdfiumEngine = ReturnType<typeof usePdfiumEngine>["engine"];

interface PdfEngineContextValue {
  engine: PdfiumEngine | null;
  isLoading: boolean;
  error: Error | null;
  requestEngine: () => void;
}

const PdfEngineContext = createContext<PdfEngineContextValue>({
  engine: null,
  isLoading: false,
  error: null,
  requestEngine: () => {},
});

export const usePdfEngine = () => useContext(PdfEngineContext);

const EngineHost = ({
  children,
}: {
  children: (
    engine: PdfiumEngine | null,
    isLoading: boolean,
    error: Error | null,
  ) => ReactNode;
}) => {
  const { engine, isLoading, error } = usePdfiumEngine();
  return <>{children(engine, isLoading, error ?? null)}</>;
};

export const PdfEngineProvider = ({ children }: { children: ReactNode }) => {
  const [shouldLoad, setShouldLoad] = useState(false);
  const requestEngine = useCallback(() => setShouldLoad(true), []);

  if (!shouldLoad) {
    return (
      <PdfEngineContext.Provider
        value={{ engine: null, isLoading: false, error: null, requestEngine }}
      >
        {children}
      </PdfEngineContext.Provider>
    );
  }

  return (
    <EngineHost>
      {(engine, isLoading, error) => (
        <PdfEngineContext.Provider
          value={{ engine, isLoading, error, requestEngine }}
        >
          {children}
        </PdfEngineContext.Provider>
      )}
    </EngineHost>
  );
};
