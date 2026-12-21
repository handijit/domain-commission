import { ProgramRefusalError } from "@handijitcom/app-kit";
import { isServiceError } from "@handijitcom/data";
import { useCallback, useEffect, useRef, useState } from "react";

import { useCommissionScreens } from "./CommissionProvider";

/** An error in the user's words: a refusal's own sentence, or that the work could not be done. */
const messageOf = (error: unknown, failed: string): string =>
  error instanceof ProgramRefusalError || isServiceError(error)
    ? error.message
    : failed;

/** What was read; the last answer stays while a newer one is on its way. */
type Load<T> = {
  readonly data: T | null;
  readonly error: string | null;
  readonly reload: () => void;
};

/** Reads when `key` changes or on `reload`; an answer to an earlier question is dropped. */
const useLoad = <T>(key: string, read: () => Promise<T>): Load<T> => {
  const { failed } = useCommissionScreens().texts.common;
  const [round, setRound] = useState(0);
  const [settled, setSettled] = useState<Omit<Load<T>, "reload">>({
    data: null,
    error: null,
  });
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  });
  useEffect(() => {
    let isCurrent = true;
    latest.current().then(
      (data) => {
        if (isCurrent) setSettled({ data, error: null });
      },
      (error: unknown) => {
        if (isCurrent)
          setSettled({ data: null, error: messageOf(error, failed) });
      }
    );
    return () => {
      isCurrent = false;
    };
  }, [key, round, failed]);
  const reload = useCallback(() => {
    setRound((value) => value + 1);
  }, []);
  return { ...settled, reload };
};

export { messageOf, useLoad };
export type { Load };
