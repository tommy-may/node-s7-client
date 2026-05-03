import type { BoolDescriptor, CharDescriptor, NumericDescriptor, Offset, StringDescriptor } from './datatype';

export type BoolTag<N extends string> = {
  name: N;
  type: BoolDescriptor['key'];
  offset: Offset;
  initialValue: boolean;
};

export type CharTag<N extends string> = {
  name: N;
  type: CharDescriptor['key'];
  offset: Offset;
  initialValue: string;
};

export type StringTag<N extends string> = {
  name: N;
  type: StringDescriptor['key'];
  dimension?: number;
  offset: Offset;
  initialValue: string;
};

export type NumericTag<N extends string> = {
  name: N;
  type: NumericDescriptor['key'];
  offset: Offset;
  initialValue: number;
};

export type TagDefinition<N extends string = string> = BoolTag<N> | CharTag<N> | StringTag<N> | NumericTag<N>;
