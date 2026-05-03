export type Bit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export type Offset = [number, Bit];

export type BoolDescriptor = {
  key: 'Bool';

  size: 1;
  wordSize: 0x01;

  get(b: Buffer, [byte, bit]: Offset): boolean;
  set(b: Buffer, [byte, bit]: Offset, value: boolean): void;

  _kind: 'bool';
};

export type CharDescriptor = {
  key: 'Char';

  size: 1;
  wordSize: 0x02;

  get(b: Buffer, [byte, bit]: Offset): string;
  set(b: Buffer, [byte, bit]: Offset, value: string): void;

  _kind: 'char';
};

export type StringDescriptor = {
  key: 'String';

  size: 256;
  wordSize: 0x02;

  get(b: Buffer, [byte, bit]: Offset): string;
  set(b: Buffer, [byte, bit]: Offset, value: string, dimension?: number): void;

  _kind: 'string';
};

export type NumericDescriptor = {
  key: 'Byte' | 'Word' | 'DWord' | 'Int' | 'DInt' | 'Real';

  size: 1 | 2 | 4;
  wordSize: 0x02 | 0x04 | 0x06 | 0x08;

  get(b: Buffer, [byte, bit]: Offset): number;
  set(b: Buffer, [byte, bit]: Offset, value: number): void;

  _kind: 'numeric';
};
