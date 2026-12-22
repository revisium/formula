/** Freezes plain data with everything in it, for what is given out and still used inside. */
export function frozen<Data>(data: Data): Data {
  if (data instanceof Object && !Object.isFrozen(data)) {
    Object.values(data).forEach((part: unknown) => {
      frozen(part);
    });
    Object.freeze(data);
  }
  return data;
}
