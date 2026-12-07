import { Badge } from '@astryxdesign/core/Badge';
import { Card } from '@astryxdesign/core/Card';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { Grid } from '@astryxdesign/core/Grid';
import { Heading } from '@astryxdesign/core/Heading';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';

import { PROJECTS, projectHref } from '../registry';

/** 홈: 프로젝트 카드 목록. 카드를 누르면 그 프로젝트 첫 페이지로 이동합니다. */
export function HomePage() {
  return (
    <VStack gap={5}>
      <VStack gap={0.5}>
        <Heading level={1}>홈</Heading>
        <Text color="secondary">
          프로젝트를 선택하세요. 새 프로젝트가 추가되면 여기에 카드가 늘어납니다.
        </Text>
      </VStack>

      <Grid columns={{ minWidth: 280, repeat: 'fit' }} gap={3}>
        {PROJECTS.map((project) => (
          <ClickableCard
            key={project.id}
            label={`${project.name} 열기`}
            href={projectHref(project)}
            padding={4}
          >
            <VStack gap={2}>
              <HStack hAlign="between" vAlign="center">
                <Heading level={2}>{project.name}</Heading>
                <Badge variant="info" label={`페이지 ${project.pages.length}개`} />
              </HStack>
              <Text color="secondary">{project.description}</Text>
              <Text type="supporting" color="secondary">
                {project.pages.map((p) => p.label).join(' · ')}
              </Text>
            </VStack>
          </ClickableCard>
        ))}

        <Card padding={4} variant="muted">
          <VStack gap={2}>
            <Heading level={2} color="disabled">
              새 프로젝트 추가 예정
            </Heading>
            <Text color="disabled">
              다음 프로젝트가 준비되면 이 자리에 카드가 생깁니다.
            </Text>
          </VStack>
        </Card>
      </Grid>
    </VStack>
  );
}
