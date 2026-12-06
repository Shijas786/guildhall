import '@rainbow-me/rainbowkit/styles.css'
import { ConnectButton, RainbowKitProvider, getDefaultConfig, lightTheme } from '@rainbow-me/rainbowkit'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { WagmiProvider, http, useAccount, useBalance, useEnsName } from 'wagmi'
import { sepolia } from 'wagmi/chains'
import { CURRENCY, fmt } from '../currency.js'

// The chain allowlist: Sepolia only. Any other chain is refused and the wallet is asked to switch.
export const ALLOWED = [CURRENCY.chainId]
const config = getDefaultConfig({
  appName: 'Guildhall',
  projectId: (import.meta.env.VITE_WC_ID as string | undefined) ?? 'fe34153f6b31c344d6cbcc7008c37144',
  chains: [sepolia],
  transports: { [sepolia.id]: http('https://ethereum-sepolia-rpc.publicnode.com') },
})
const client = new QueryClient()
const theme = lightTheme({ accentColor: '#111', accentColorForeground: '#fff', borderRadius: 'large', fontStack: 'system' })

export function WalletProvider({ children }: { children: React.ReactNode }) {
  return <WagmiProvider config={config}><QueryClientProvider client={client}><RainbowKitProvider theme={theme} initialChain={sepolia}>{children}</RainbowKitProvider></QueryClientProvider></WagmiProvider>
}

// ready = a wallet is connected and it is on Sepolia. Anything that moves money asks for this first.
export function useWallet() {
  const { address, isConnected, chainId } = useAccount()
  const wrong = isConnected && !ALLOWED.includes(chainId ?? 0)
  return { address, connected: isConnected, wrong, ready: isConnected && !wrong }
}

export function WalletBar() {
  const { address } = useAccount()
  const bal = useBalance({ address, chainId: sepolia.id, query: { enabled: !!address, refetchInterval: 15000 } })
  const ens = useEnsName({ address, chainId: sepolia.id, query: { enabled: !!address } })
  return (
    <ConnectButton.Custom>
      {({ account, chain, openConnectModal, openAccountModal, openChainModal, mounted }) => {
        if (!mounted) return null
        if (!account || !chain) return <div className="panel wallet"><button className="primary" onClick={openConnectModal}>Connect wallet</button><span className="hint">Watch freely. Connect to post, fund or rent.</span></div>
        if (chain.unsupported) return <div className="panel wallet"><span className="st MOCK">Wrong network</span><button className="primary" onClick={openChainModal}>Switch to Sepolia</button><button onClick={openAccountModal}>{account.displayName}</button></div>
        return (
          <div className="panel wallet">
            <span className="net">{CURRENCY.network}</span>
            <b>{bal.data ? fmt(bal.data.value) : '… ETH'}</b>
            <button onClick={openAccountModal}>{ens.data ?? account.displayName}</button>
          </div>
        )
      }}
    </ConnectButton.Custom>
  )
}
