import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { Gallery } from './gallery';

export default async function DesignSystem() {
  await connection(); // read the setting when the page is opened, not when the app is built
  if (process.env.COMPONENT_LIBRARY !== 'true') notFound();
  return <Gallery />;
}
