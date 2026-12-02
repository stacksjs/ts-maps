<script lang="ts">
  // Props changed from the test through `set`.
  import AddressAutocomplete from '../../src/AddressAutocomplete.svelte'

  export let props: Record<string, any>

  export function set(next: Record<string, any>): void {
    props = next
  }
</script>

<AddressAutocomplete {...(props as any)} />
