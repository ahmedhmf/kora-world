export interface ProductGroupSummary {
  id: number;
  name: string;
  variantCount: number;
  createdAt: string;
  updatedAt: string;
}
export interface ProductGroupMembership {
  productId: number;
  groupId: number;
  groupName: string;
  sizeLabel: string | null;
  colorLabel: string | null;
}
export interface ProductGroupVariant {
  productId: number;
  groupId: number;
  articleNumber: string;
  name: string;
  category: string | null;
  productSize: string | null;
  sizeLabel: string | null;
  colorLabel: string | null;
  isActive: boolean;
}
export interface ProductGroupDetail extends ProductGroupSummary {
  variants: ProductGroupVariant[];
}
export interface ProductGroupCandidate {
  productId: number;
  articleNumber: string;
  name: string;
  category: string | null;
  productSize: string | null;
  groupId: number | null;
  groupName: string | null;
  sizeLabel: string | null;
  colorLabel: string | null;
}
export interface SetGroupVariantInput {
  expectedGroupId: number | null;
  sizeLabel?: string | null;
  colorLabel?: string | null;
}
