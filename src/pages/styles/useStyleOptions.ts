import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { getMg01Options, getMg02Options, getMg03Options } from "@/lib/mg-lookup";
import { depthDisplayLabels } from "@/lib/style-tracker-depth";
import { fetchCustomerOptions, fetchDepthOptions, fetchDesignerOptions, fetchFactoryOptions, fetchLicensorOptions, fetchPackagingTypeOptions } from "./api";
import { buildLicensorPropertyOptions, fetchPropertyOptions, fetchSizeOptions, normalized } from "./helpers";
import type { DescriptionEditorOptions } from "./types";

export type StyleOptions = ReturnType<typeof useStyleOptions>["options"];

/**
 * The lists staff choose from in Master Data. A list that has not loaded stays
 * undefined, which pauses editing for the columns that must check against it.
 */
export function useStyleOptions() {
  const customerOptionsQuery = useQuery({ queryKey: ["style-tracker-customer-options"], queryFn: fetchCustomerOptions });
  const licensorOptionsQuery = useQuery({ queryKey: ["style-tracker-licensor-options"], queryFn: fetchLicensorOptions });
  const propertyOptionsQuery = useQuery({ queryKey: ["style-tracker-property-options"], queryFn: fetchPropertyOptions });
  const sizeOptionsQuery = useQuery({ queryKey: ["style-tracker-size-options"], queryFn: fetchSizeOptions });
  const designerOptionsQuery = useQuery({ queryKey: ["style-tracker-designer-options"], queryFn: fetchDesignerOptions });
  const factoryOptionsQuery = useQuery({ queryKey: ["style-tracker-factory-options"], queryFn: fetchFactoryOptions });
  const packagingTypeOptionsQuery = useQuery({ queryKey: ["style-tracker-packaging-type-options"], queryFn: fetchPackagingTypeOptions });
  const depthOptionsQuery = useQuery({ queryKey: ["style-tracker-depth-options"], queryFn: fetchDepthOptions });

  const customerById = useMemo(() => new Map((customerOptionsQuery.data ?? []).map((option) => [option.id, option.name])), [customerOptionsQuery.data]);
  const designerKeys = useMemo(() => new Set((designerOptionsQuery.data ?? []).map((name) => normalized(name))), [designerOptionsQuery.data]);
  const depthLabels = useMemo(() => depthDisplayLabels(depthOptionsQuery.data ?? []), [depthOptionsQuery.data]);
  const packagingTypeKeys = useMemo(() => new Set((packagingTypeOptionsQuery.data ?? []).map((name) => normalized(name))), [packagingTypeOptionsQuery.data]);
  const description = useMemo<DescriptionEditorOptions>(() => {
    const mg01Options = getMg01Options();
    const mg01CodeByName = new Map(mg01Options.map((option) => [option.name, option.code]));
    return {
      mg01: mg01Options.map((option) => option.name),
      mg02: (mg01) => getMg02Options(mg01CodeByName.get(mg01)).map((option) => option.name),
      mg03: (mg01, mg02) => {
        const mg01Code = mg01CodeByName.get(mg01);
        const mg02Code = getMg02Options(mg01Code).find((option) => option.name === mg02)?.code;
        return getMg03Options(mg01Code, mg02Code).map((option) => option.name);
      },
      licensorProperty: buildLicensorPropertyOptions(propertyOptionsQuery.data ?? []),
      size: sizeOptionsQuery.data ?? [],
    };
  }, [propertyOptionsQuery.data, sizeOptionsQuery.data]);

  const customers = customerOptionsQuery.data;
  const licensors = licensorOptionsQuery.data;
  const designers = designerOptionsQuery.data;
  const factories = factoryOptionsQuery.data;
  const packagingTypes = packagingTypeOptionsQuery.data;
  const depths = depthOptionsQuery.data;
  const sizes = sizeOptionsQuery.data;
  // One object that changes only when a list changes: the grid's columns depend on it.
  const options = useMemo(
    () => ({ customers, customerById, licensors, designers, designerKeys, factories, packagingTypes, packagingTypeKeys, depths, depthLabels, sizes, description }),
    [customers, customerById, licensors, designers, designerKeys, factories, packagingTypes, packagingTypeKeys, depths, depthLabels, sizes, description],
  );
  return { options, sizeOptionsQuery };
}
