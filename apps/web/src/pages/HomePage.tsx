import { SeoHead } from '../components/SeoHead'
import { HeroSection } from '../components/home/HeroSection'
import { AssistantMap } from '../components/home/AssistantMap'
import { DemoVideo, HowItWorks, ReaderTools, ShortAnswers } from '../components/home/HowItWorks'
import { useTranslation } from '../hooks/useTranslation'
import '../styles/home.css'

export function HomePage() {
  const { t } = useTranslation()

  return (
    <div className="home-page">
      <SeoHead title={t('home.hero.seoTitle')} description={t('home.hero.seoDescription')} />
      <HeroSection />
      <AssistantMap />
      <DemoVideo />
      <HowItWorks />
      <ReaderTools />
      <ShortAnswers />
    </div>
  )
}
