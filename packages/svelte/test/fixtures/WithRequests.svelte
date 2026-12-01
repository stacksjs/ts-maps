<script lang="ts">
  // The request props, changed from the test through these setters.
  import Map from '../../src/Map.svelte'

  export let onLoad: ((map: any) => void) | undefined = undefined
  export let transformRequest: ((url: string, type: string) => any) | undefined = undefined
  export let requestHeaders: Record<string, Record<string, string>> | undefined = undefined

  export function set(next: { transformRequest?: (url: string, type: string) => any, requestHeaders?: Record<string, Record<string, string>> }): void {
    transformRequest = next.transformRequest
    requestHeaders = next.requestHeaders
  }
</script>

<Map center={[0, 0]} zoom={2} {onLoad} {transformRequest} {requestHeaders} />
