import { StructureBuilder } from 'sanity/structure'
import { orderableDocumentListDeskItem } from '@sanity/orderable-document-list'
import { TagIcon } from '@sanity/icons'

export const myStructure = (S: StructureBuilder, context: any) =>
  S.list()
    .title('Content')
    .items([
      S.documentTypeListItem('companyInfo').title('Company Info'),
      S.divider(),
      S.documentTypeListItem('project').title('Project (The Reel)'),
      S.documentTypeListItem('studioCapabilities').title('Studio Capabilities Images'),
      S.divider(),
      S.listItem()
        .title('Gallery Categories')
        .child(
          S.list()
            .title('Gallery Categories')
            .items([
              orderableDocumentListDeskItem({
                type: 'galleryItem',
                title: 'Photography',
                id: 'category-photography',
                filter: 'category == "Photography"',
                S,
                context,
              }),
              orderableDocumentListDeskItem({
                type: 'galleryItem',
                title: 'Videography',
                id: 'category-videography',
                filter: 'category == "Videography"',
                S,
                context,
              }),
              orderableDocumentListDeskItem({
                type: 'galleryItem',
                title: 'Cinematography',
                id: 'category-cinematography',
                filter: 'category == "Cinematography"',
                S,
                context,
              }),
            ])
        ),
      S.divider(),
      S.listItem()
        .title('Event Albums')
        .child(
          S.list()
            .title('Event Albums')
            .items([
              orderableDocumentListDeskItem({
                type: 'eventAlbum',
                title: 'All Event Albums',
                id: 'event-albums-list',
                S,
                context,
              }),
              S.divider(),
              S.listItem()
                .title('Event Media Items')
                .child(
                  S.documentList()
                    .title('Event Media Items')
                    .apiVersion('2023-01-01')
                    .filter('_type == "galleryItem" && category == "Event Media"')
                ),
            ])
        ),
      S.divider(),
      S.listItem()
        .title('Tags')
        .icon(TagIcon)
        .child(
          S.list()
            .title('Tags')
            .items([
              // every tag; + at the top makes a new one, clicking a tag edits it and lists what uses it
              S.listItem()
                .title('All Tags')
                .icon(TagIcon)
                .child(
                  S.documentTypeList('tag')
                    .title('All Tags')
                    .defaultOrdering([{field: 'title', direction: 'asc'}])
                    .child((tagId: string, { params }) =>
                      // + makes a new tag: open its form straight away, there is nothing tagged yet
                      params?.template
                        ? S.document().schemaType('tag').documentId(tagId)
                        : S.list()
                            .title('Tag')
                            .items([
                              S.listItem()
                                .title('Edit tag')
                                .icon(TagIcon)
                                .child(S.document().schemaType('tag').documentId(tagId)),
                              S.listItem()
                                .title('Gallery items with this tag')
                                .child(
                                  S.documentList()
                                    .title('Tagged items')
                                    .schemaType('galleryItem')
                                    .apiVersion('2023-01-01')
                                    .filter('_type == "galleryItem" && references($tagId)')
                                    .params({tagId}),
                                ),
                            ]),
                    ),
                ),
              S.listItem()
                .title('Untagged Photography & Videography')
                .child(
                  S.documentList()
                    .title('Untagged items')
                    .schemaType('galleryItem')
                    .apiVersion('2023-01-01')
                    .filter(
                      '_type == "galleryItem" && category in ["Photography", "Videography"] && count(coalesce(tags, [])) == 0',
                    ),
                ),
            ]),
        ),
      S.documentTypeListItem('galleryItem').title('All Gallery Items (Raw List)'),
    ])
