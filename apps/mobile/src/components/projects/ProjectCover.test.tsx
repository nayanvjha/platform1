import { fireEvent, render } from '@testing-library/react-native';
import { ProjectCover } from './ProjectThumb';

// Prototype 10 (05c): the project's own photograph leads the project page, full width.
describe('ProjectCover', () => {
  it('shows the cover at display size with the session token', () => {
    const { getByTestId } = render(<ProjectCover id="p1" hasCover token="t" />);
    const img = getByTestId('project-cover-wide');
    type CoverSource = { uri: string; headers: Record<string, string> };
    const [src] = (img.props as { source: [CoverSource] }).source;
    expect(src.uri).toContain('/home-projects/p1/cover/image?variant=display');
    expect(src.headers).toEqual({ Authorization: 'Bearer t' });
  });

  it('shows nothing when the project has no cover', () => {
    const { queryByTestId } = render(<ProjectCover id="p1" hasCover={false} token="t" />);
    expect(queryByTestId('project-cover-wide')).toBeNull();
  });

  it('shows nothing once the picture fails to load', () => {
    const { getByTestId, queryByTestId } = render(<ProjectCover id="p1" hasCover token="t" />);
    fireEvent(getByTestId('project-cover-wide'), 'error');
    expect(queryByTestId('project-cover-wide')).toBeNull();
  });
});
