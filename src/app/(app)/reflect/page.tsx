import { redirect } from "next/navigation";

/** `/reflect` opens the first report (#246), keeping any filters in the URL. */
export default async function ReflectPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const entries = Object.entries(await searchParams).flatMap(([key, value]) =>
    [value ?? []].flat().map((v): [string, string] => [key, v]),
  );
  const query = new URLSearchParams(entries).toString();
  redirect(`/reflect/spending${query && `?${query}`}`);
}
