import { Button, Group, Modal, Stack, Text, TextInput } from '@mantine/core'
import { IconFolder } from '@tabler/icons-react'
import { type FormEvent, useState } from 'react'
import { useCreateFolder, useDeleteFolder, useRenameFolder } from '../data/queries.ts'

const NAME_HINT = 'Characters like : ? * are replaced with look-alikes.'

export function NewFolderModal(props: { onClose: () => void; onCreated: (name: string) => void }) {
  const [name, setName] = useState('')
  const create = useCreateFolder()

  function submit(event: FormEvent) {
    event.preventDefault()
    create.mutate(name, {
      onSuccess: (folder) => {
        props.onCreated(folder.name)
        props.onClose()
      },
    })
  }

  return (
    <Modal opened onClose={props.onClose} title="New folder" centered>
      <form onSubmit={submit}>
        <Stack gap="md">
          <TextInput
            label="Folder name"
            description={NAME_HINT}
            leftSection={<IconFolder size={16} />}
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            error={create.error?.message}
            data-autofocus
          />
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={props.onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending} disabled={name.trim() === ''}>
              Create
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

export function RenameFolderModal(props: {
  folder: string
  onClose: () => void
  onRenamed: (name: string) => void
}) {
  const [name, setName] = useState(props.folder)
  const rename = useRenameFolder()

  function submit(event: FormEvent) {
    event.preventDefault()
    rename.mutate(
      { folder: props.folder, name },
      {
        onSuccess: (renamed) => {
          props.onRenamed(renamed.name)
          props.onClose()
        },
      },
    )
  }

  return (
    <Modal opened onClose={props.onClose} title="Rename folder" centered>
      <form onSubmit={submit}>
        <Stack gap="md">
          <TextInput
            label="New name"
            description={`Files inside keep their names. ${NAME_HINT}`}
            leftSection={<IconFolder size={16} />}
            value={name}
            onChange={(event) => setName(event.currentTarget.value)}
            error={rename.error?.message}
            data-autofocus
          />
          <Group justify="flex-end" gap="xs">
            <Button variant="default" onClick={props.onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={rename.isPending} disabled={name.trim() === ''}>
              Rename
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}

export function DeleteFolderModal(props: {
  folder: string
  onClose: () => void
  onDeleted: () => void
}) {
  const remove = useDeleteFolder()
  return (
    <Modal opened onClose={props.onClose} title="Delete folder?" centered>
      <Stack gap="md">
        <Text>“{props.folder}” is empty and will be removed from the download folder.</Text>
        {remove.error && (
          <Text c="red.9" fz="sm">
            {remove.error.message}
          </Text>
        )}
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={props.onClose}>
            Cancel
          </Button>
          <Button
            color="red.9"
            loading={remove.isPending}
            onClick={() =>
              remove.mutate(props.folder, {
                onSuccess: () => {
                  props.onDeleted()
                  props.onClose()
                },
              })
            }
          >
            Delete folder
          </Button>
        </Group>
      </Stack>
    </Modal>
  )
}
