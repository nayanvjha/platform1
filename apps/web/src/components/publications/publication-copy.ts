import { SHARE_LINK_GONE_TEXT } from '@tatva/contracts';

/**
 * PT-08 words for a published board's public page (`/p/{id}`). A private, withdrawn, held or
 * unknown page all read the same "gone" words, so a link never tells anyone that something exists.
 */
export const PUBLICATION_COPY = {
  page_title: 'A board published on Tatva',
  published_by: (name: string) => `Published by ${name}`,
  published_on: (when: string) => `Published ${when}`,
  items_heading: 'What is on this board',
  item_count: (n: number) => (n === 1 ? '1 item' : `${n} items`),
  note: 'Note',
  colour: 'Colour',
  label: 'Label',
  not_indexed: 'Shared by link. Search engines do not list this page.',
  gone: `${SHARE_LINK_GONE_TEXT}.`,
  gone_help: 'Ask the person who sent it for a new link.',
  failed: 'This page could not be loaded just now.',
  failed_help: 'Try again in a minute.',
  make_own: 'Make your own on Tatva',
} as const;
